import { visiting } from '../../shared/visitor';
import { tr, trf } from '../../i18n';
// The window Courier's pocket opens: four gadgets, and each one's page. The Floor Portal lists the other
// floors; the replay player plays the office's newest timelapse (GET /doraemon/timelapse/latest), saying
// so when today's isn't made yet; the flight kit takes off at once; the briefing player plays the newest
// explainer video, if the projector has one (GET /projector/latest). Made of the interface kit (ui/kit).
import { DORAEMON_TIMELAPSE } from '../../../shared/features';
import type { FloorInfo } from '../../../shared/protocol';
import { floorTitle } from '../../shared/project-floors';
import { h, openModal, type Modal } from '../../ui/dom';
import { icon, type IconName } from '../../ui/kit';
import './ui.css';

export type Gadget = 'door' | 'timemachine' | 'copter' | 'bread';

export interface PocketDeps {
  /** The floors you could go to: every other one that's open. */
  floors(): FloorInfo[];
  /** Sends you through the Floor Portal to `floorId`; the window has closed by then. */
  door(floorId: string): void;
  /** Puts the flight kit on you; the window has closed by then. */
  copter(): void;
  /** Called once the window is gone, however it went. */
  closed(): void;
}

/** What the newest timelapse is, as the server says (server/http/routes/doraemon.ts). */
export interface Latest {
  none?: true;
  name?: string;
  date?: string;
  isToday?: boolean;
  today?: string;
  url?: string;
}

const GADGETS: { id: Gadget; icon: IconName; name: () => string; what: () => string }[] = [
  { id: 'door', icon: 'door-open', name: () => tr("Floor Portal"), what: () => tr("Go to another floor") },
  { id: 'timemachine', icon: 'history', name: () => tr("Daily Replay"), what: () => tr("Watch today's office replay") },
  { id: 'copter', icon: 'sparkle', name: () => tr("Flight Kit"), what: () => tr("Fly around this floor for a while") },
  { id: 'bread', icon: 'book-open', name: () => tr("Briefing"), what: () => tr("Watch the latest explainer video") },
];

/** What the replay player's page says about `latest`: play it, or why not (and, for an older one, a way to watch it anyway). */
export function timeMachineState(latest: Latest | null): { kind: 'play'; url: string; date: string } | { kind: 'notToday'; older?: { url: string; date: string } } | { kind: 'error' } {
  if (!latest) return { kind: 'error' };
  if (latest.none || !latest.url || !latest.date) return { kind: 'notToday' };
  if (latest.isToday) return { kind: 'play', url: latest.url, date: latest.date };
  return { kind: 'notToday', older: { url: latest.url, date: latest.date } };
}

let current: Modal | null = null;

export function pocketOpen(): boolean {
  return !!current;
}

/** Opens the pocket, at its list of gadgets or straight at one's page. */
export function openPocket(deps: PocketDeps, start?: Gadget): void {
  if (current) return;
  const title = h('h2', {}, tr("Toolkit"));
  const back = h('button.ui-btn.ghost.icon.pocket-back', { type: 'button', 'aria-label': tr("Back"), title: tr("Back") }, icon('chevron-left'));
  const body = h('div.ui-body');
  const win = h('div.ui-window.doraemon-pocket', { role: 'dialog', 'aria-label': tr("Toolkit") }, h('header.ui-titlebar', {}, back, h('span.ui-iconblock', {}, icon('sparkles', { size: 14 })), title), body);
  let video: HTMLVideoElement | null = null;
  const stopVideo = () => {
    if (!video) return;
    video.pause();
    video.removeAttribute('src');
    video.load();
    video = null;
  };

  function page(name: string, ...children: (Node | string)[]) {
    stopVideo();
    title.textContent = name;
    body.replaceChildren(...children);
  }

  function list() {
    back.classList.add('ui-hidden');
    page(
      tr("Toolkit"),
      h(
        'div.pocket-grid',
        {},
        ...GADGETS.filter(g => !visiting() || !['timemachine', 'bread'].includes(g.id)).map((g) => h('button.pocket-gadget', { type: 'button', 'data-gadget': g.id, onclick: () => open(g.id) }, h('span.ui-iconblock', {}, icon(g.icon, { size: 16 })), h('b', {}, g.name()), h('span', {}, g.what()))),
      ),
    );
  }

  function open(id: Gadget) {
    if (visiting() && (id === 'timemachine' || id === 'bread')) return;
    back.classList.remove('ui-hidden');
    const g = GADGETS.find((x) => x.id === id)!;
    if (id === 'door') return doorPage(g.name());
    if (id === 'timemachine') return void filmPage(g.name(), DORAEMON_TIMELAPSE.latest, true);
    if (id === 'bread') return void filmPage(g.name(), '/projector/latest', false);
    modal.close();
    deps.copter();
  }

  function doorPage(name: string) {
    const floors = deps.floors();
    if (!floors.length) return page(name, h('div.ui-empty.pocket-empty', {}, h('b', {}, tr("This is the only floor"))));
    page(
      name,
      h(
        'div.pocket-floors',
        {},
        ...floors.map((f) =>
          h(
            'button.ui-row.pocket-floor',
            { type: 'button', 'data-floor': f.id, onclick: () => (modal.close(), deps.door(f.id)) },
            icon('door-open', { size: 14 }),
            h('span.pocket-floor-name', {}, floorTitle(f)),
            h('span.meta', {}, f.workers ? trf("{0} at work", f.workers) : ''),
          ),
        ),
      ),
    );
  }

  /** A page that asks `from` for the newest film and plays it. `daily`: the replay player, which wants today's. */
  async function filmPage(name: string, from: string, daily: boolean) {
    page(name, h('div.pocket-loading', {}, h('span.ui-spinner'), tr("Loading")));
    let latest: Latest | null = null;
    try {
      const res = await fetch(from, { cache: 'no-store' });
      latest = res.ok ? ((await res.json()) as Latest) : res.status === 404 ? { none: true } : null;
    } catch {
      latest = null;
    }
    if (title.textContent !== name || !current) return;
    const play = (url: string, caption: string) => {
      const v = h('video.pocket-video', { controls: true, playsinline: true, autoplay: true, src: url }) as HTMLVideoElement;
      page(name, v, h('p.ui-note.pocket-caption', {}, caption));
      video = v;
      void v.play().catch(() => {});
    };
    if (!daily) {
      if (latest && !latest.none && latest.url) return play(latest.url, tr("The latest explainer video"));
      return page(name, h('div.ui-empty.pocket-empty', {}, h('b', {}, latest ? tr("No explainer video yet") : tr("Couldn't reach the office"))));
    }
    const state = timeMachineState(latest);
    if (state.kind === 'play') return play(state.url, trf("The office on {0}", state.date));
    if (state.kind === 'error') return page(name, h('div.ui-empty.pocket-empty', {}, h('b', {}, tr("Couldn't reach the office"))));
    const older = state.older;
    page(
      name,
      h(
        'div.ui-empty.pocket-empty.pocket-none',
        {},
        h('b', {}, tr("Today's replay isn't made yet")),
        older ? h('button.ui-btn.sm', { type: 'button', onclick: () => play(older.url, trf("The office on {0}", older.date)) }, trf("Watch {0}'s replay", older.date)) : '',
      ),
    );
  }

  const modal = openModal(win, {
    onClose: () => {
      stopVideo();
      current = null;
      deps.closed();
    },
  });
  current = modal;
  back.addEventListener('click', list);
  if (start) open(start);
  else list();
}

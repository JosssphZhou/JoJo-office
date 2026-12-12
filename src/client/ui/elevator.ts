import { floorTitle, floorDescription } from '../shared/project-floors';
import { tr, trf } from '../i18n';
import './elevator.css';
import type { CloneProgress, FloorInfo, RepoChoice, ServerMsg } from '../../shared/protocol';
import { cloneStep, floorPalette, normalizeRepo, sameRepo } from '../../shared/floors';
import { ROOF, ROOF_NAME } from '../../shared/rooftop';
import { CASTLE_FLOOR } from '../../shared/castle';
import type { Net } from '../net';
import { store } from '../state';
import { observing } from '../shared/hiring';
import { h, openModal, timeAgo, toast, type Modal } from './dom';
import { icon, withIcon, type IconName } from './kit';
import { confirmDialog } from './prompt';

// The elevator's panel: a button for every floor (every project), and "add a project", which clones
// one of the repositories the office's gh login can see and makes it a new floor. The first time
// the office runs there are no floors, and this is where you start. Admins can take a floor off the
// building here too; its checkout stays on disk. Under the floors, it goes down to the garage.

/**
 * The garage under the building, where the elevator goes too. It isn't a floor: it's down under the
 * one you're on (from the roof, the bottom one), level with the street.
 */
export const GARAGE = '@garage';

export interface ElevatorOptions {
  net: Net;
  /** Rides to a floor, the roof (ROOF) or the garage (GARAGE). */
  ride(floorId: string): void;
  /** You're down in the garage (or out on the street), under the floor you're on. */
  downstairs(): boolean;
}

/** How many repositories the list shows at once; typing narrows it down. */
const SHOWN = 60;
/** Ask gh for the repositories again after this long. */
const REPOS_STALE_MS = 5 * 60_000;
/** Longer than the office takes to ask GitHub about a repository before its clone starts. */
const START_MS = 60_000;

/** Panels waiting on a clone; each says whether the answer was for it. */
const addedWaiters = new Set<(msg: Extract<ServerMsg, { t: 'floor.added' }>) => boolean>();

/** Main feeds server messages through here, so a panel waiting on its clone hears back. */
export function routeElevatorMessage(msg: ServerMsg) {
  if (msg.t !== 'floor.added') return;
  let heard = false;
  for (const fn of addedWaiters) heard = fn(msg) || heard;
  // The panel was closed while it cloned: a clone that failed still says why.
  if (!heard && msg.error) toast(msg.error, 'warn');
}

/** A count with its icon, like the workers waiting on a floor. */
const stat = (glyph: IconName, n: number, title: string, cls?: string) => h('span', { title, class: cls }, icon(glyph, { size: 13 }), String(n));

/** How far through its step a floor's clone is, as a bar (none until git gives a percentage). */
function cloneBar(p: CloneProgress | undefined): HTMLElement | null {
  if (p?.percent === undefined) return null;
  return h('span.clone-bar', { role: 'progressbar', 'aria-label': p.step, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(p.percent) }, h('span', { style: `width:${p.percent}%` }));
}

let current: Modal | null = null;

export function elevatorPanelOpen(): boolean {
  return !!current;
}

export function openElevator(opts: ElevatorOptions): void {
  if (current) return;
  // Nowhere to go yet: the panel greets you. It closes like any other; the elevator (or the floor
  // name in the corner) opens it again.
  const setup = !store.floor;
  const { net } = opts;
  let filter = '';
  let selected: string | null = null;
  let adding: string | null = null;
  /** The office has started cloning `adding` (it's on the floor list). */
  let seen = false;
  let startTimer: number | undefined;
  let error = '';
  let showAdd = setup || !store.floors.length;
  /** The search box and list are in place (rebuilding them would lose the focus mid-typing). */
  let built = false;

  const floorsEl = h('div.floors');
  const addEl = h('div.add');
  const input = h('input.ui-input', { type: 'text', placeholder: tr("Search"), 'aria-label': tr("Repository"), autocomplete: 'off', spellcheck: 'false' }) as HTMLInputElement;
  const listEl = h('div.repo-list', { role: 'listbox', 'aria-label': tr("Repositories") });
  const statusEl = h('div');
  const addBtn = h('button.ui-btn.primary', { type: 'button' }, ...withIcon('arrow-up-down', tr("Add floor")));
  const refreshBtn = h('button.ui-btn.icon', { type: 'button', title: tr("Ask GitHub for the list again"), 'aria-label': tr("Ask GitHub for the list again") }, icon('refresh'));

  // Where clones go. Admins can move it right here: the first project is when it matters.
  const dirInput = h('input.ui-input', { type: 'text', placeholder: '~/Workspace', 'aria-label': tr("Workspace folder"), spellcheck: 'false', autocomplete: 'off' }) as HTMLInputElement;
  const dirSave = h('button.ui-btn.primary', { type: 'button' }, tr("Save"));
  const dirCancel = h('button.ui-btn', { type: 'button' }, tr("Cancel"));
  const dirEl = h('div.ui-field-row.dir-pick.hidden', {}, dirInput, dirSave, dirCancel);
  const editDir = (on: boolean) => {
    dirEl.classList.toggle('hidden', !on);
    if (!on) return;
    dirInput.value = store.projectsDir.dir;
    setTimeout(() => dirInput.focus(), 0);
  };
  const saveDir = () => {
    const dir = dirInput.value.trim();
    if (!dir) return dirInput.focus();
    // The server says why it can't, if it can't; the folder moving closes this.
    if (dir === store.projectsDir.dir) editDir(false);
    else net.send({ t: 'floor.projectsDir', dir });
  };
  dirSave.addEventListener('click', saveDir);
  dirCancel.addEventListener('click', () => editDir(false));
  dirInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) saveDir();
  });

  const needRepos = () => {
    const r = store.repos;
    if (r.loading || (r.at && Date.now() - r.at < REPOS_STALE_MS && !r.error)) return;
    store.repos = { ...r, loading: true };
    net.send({ t: 'floor.repos' });
  };

  /** What "Add floor" would add: the row picked, else what's typed if it's owner/name. */
  const choice = (): string | undefined => selected ?? normalizeRepo(filter);

  const floorButton = (f: FloorInfo, i: number) => {
    // Down in the garage, your floor is somewhere to go back up to.
    const mine = f.id === store.floor;
    const here = mine && !opts.downstairs();
    const p = floorPalette(f.palette);
    const stats: HTMLElement[] = [];
    if (f.cloning) stats.push(h('span', { title: f.clone?.detail ?? tr("Being cloned") }, icon('hourglass', { size: 13 }), cloneStep(f.clone)));
    else {
      if (f.busy) stats.push(stat('hard-hat', f.busy, tr("Working")));
      if (f.waiting) stats.push(stat('hand', f.waiting, tr("Waiting on someone"), 'waiting'));
      stats.push(stat('laptop', f.workers, tr("Workers at desks")));
      if (f.people) stats.push(stat('user', f.people, tr("People on this floor")));
    }
    const btn = h(
      'button.floor-btn',
      { type: 'button', class: here ? 'here' : '', disabled: f.cloning || here, title: here ? tr("You're on this floor") : f.cloning ? tr("Still being cloned") : trf("Ride {0}to {1}", mine ? tr("back up ") : '', floorTitle(f)) },
      h('span.floor-no', { style: `--floor:${p.trim}` }, String(i + 1)),
      h(
        'span.floor-text',
        {},
        h('span.floor-name', {}, floorTitle(f), here ? h('span.here-tag', {}, tr("you are here")) : mine ? h('span.here-tag', {}, tr("your floor")) : null),
        h('span.floor-sub', {}, [floorDescription(f), f.cloning ? f.clone?.detail : ''].filter(Boolean).join('\u2003')),
        f.cloning ? cloneBar(f.clone) : null,
      ),
      h('span.floor-stats', {}, ...stats),
    );
    btn.addEventListener('click', () => {
      if (here || f.cloning) return;
      modal.close();
      opts.ride(f.id);
    });
    return btn;
  };

  /** The floor's button, with a trash can beside it for admins to take it off the building (a stop button while it's cloned). */
  const floorRow = (f: FloorInfo, i: number) => {
    const btn = floorButton(f, i);
    if (f.cloning) {
      if (!store.me.admin && !(adding && sameRepo(f.repo, adding))) return btn;
      const stop = h('button.ui-btn.icon.floor-off', { type: 'button', title: trf("Stop cloning {0}", f.repo ?? floorTitle(f)), 'aria-label': trf("Stop cloning {0}", floorTitle(f)) }, icon('stop'));
      stop.addEventListener('click', () => confirmDialog(trf("Stop cloning {0}?", f.repo ?? floorTitle(f)), '', tr("Stop cloning"), () => net.send({ t: 'floor.cancel', floor: f.id })));
      return h('div.floor-row', {}, btn, stop);
    }
    if (!store.me.admin || observing()) return btn;
    const off = h('button.ui-btn.icon.floor-off', { type: 'button', title: trf("Take {0} off the building", floorTitle(f)), 'aria-label': trf("Remove {0}", floorTitle(f)) }, icon('trash'));
    off.addEventListener('click', () => confirmRemove(f));
    return h('div.floor-row', {}, btn, off);
  };

  /** The question, and two facts under it: how many workers stop, and that the checkout stays. */
  const confirmRemove = (f: FloorInfo) => {
    const facts = [f.workers ? trf("{0} worker{1} stop{2}", f.workers, f.workers === 1 ? '' : 's', f.workers === 1 ? 's' : '') : '', tr("Files kept")];
    confirmDialog(trf("Take {0} off the building?", floorTitle(f)), facts.filter(Boolean).join('\u2003'), tr("Remove floor"), () => net.send({ t: 'floor.remove', floor: f.id }));
  };

  /** The roof, over every floor: the rooftop bar. */
  const roofButton = () => {
    const here = store.floor === ROOF;
    const people = [...store.peers.values()].filter((p) => p.floor === ROOF).length;
    const btn = h(
      'button.floor-btn',
      { type: 'button', class: here ? 'here' : '', disabled: here, title: here ? tr("You're up on the roof") : trf("Ride up to the {0}", tr(ROOF_NAME).toLowerCase()) },
      h('span.floor-no.special', {}, icon('martini', { size: 17 })),
      h('span.floor-text', {}, h('span.floor-name', {}, tr(ROOF_NAME), here ? h('span.here-tag', {}, tr("you are here")) : null), h('span.floor-sub')),
      h('span.floor-stats', {}, people ? stat('user', people, tr("People up there")) : ''),
    );
    btn.addEventListener('click', () => {
      if (here) return;
      modal.close();
      opts.ride(ROOF);
    });
    return btn;
  };

  /** Under floor 1: the garage, level with the street. */
  const garageButton = () => {
    const here = opts.downstairs();
    const btn = h(
      'button.floor-btn',
      { type: 'button', class: here ? 'here' : '', disabled: here, title: here ? tr("You're down at the street") : tr("Ride down to the garage") },
      h('span.floor-no.special', {}, icon('car', { size: 17 })),
      h('span.floor-text', {}, h('span.floor-name', {}, tr("Garage"), here ? h('span.here-tag', {}, tr("you are here")) : null), h('span.floor-sub')),
      h('span.floor-stats', {}),
    );
    btn.addEventListener('click', () => {
      if (here) return;
      modal.close();
      opts.ride(GARAGE);
    });
    return btn;
  };

  /** Under the garage: the castle (shared/castle.ts), the boss's alone. */
  const castleButton = () => {
    const here = store.floor === CASTLE_FLOOR;
    const btn = h(
      'button.floor-btn',
      { type: 'button', class: here ? 'here' : '', disabled: here, title: tr('Underground castle') },
      h('span.floor-no.special', {}, icon('flame', { size: 17 })),
      h('span.floor-text', {}, h('span.floor-name', {}, tr('Underground castle'), here ? h('span.here-tag', {}, tr("you are here")) : null), h('span.floor-sub')),
      h('span.floor-stats', {}),
    );
    btn.addEventListener('click', () => {
      if (here) return;
      modal.close();
      opts.ride(CASTLE_FLOOR);
    });
    return btn;
  };

  const renderFloors = () => {
    const floors = store.floors;
    const built = floors.some((f) => !f.cloning);
    // Top floor first, the way an elevator's buttons stack, with the roof over them, floor 1 and then the garage at the bottom.
    floorsEl.replaceChildren(
      ...(built ? [roofButton()] : []),
      ...(floors.length ? floors.map(floorRow).reverse() : [h('p.empty.ui-empty', {}, tr("No floors yet."))]),
      ...(built ? [garageButton()] : []),
      ...(built && observing() && !store.me.visitor ? [castleButton()] : []),
    );
  };

  const repoRow = (r: RepoChoice) => {
    const floor = store.floors.find((f) => sameRepo(f.repo, r.name));
    const row = h(
      'div.repo',
      { role: 'option', class: selected && sameRepo(selected, r.name) ? 'sel' : '', 'aria-selected': String(!!selected && sameRepo(selected, r.name)), title: r.description ?? r.name },
      h('span.nm', {}, r.name),
      r.private ? h('span.priv', { title: tr("Private") }, icon('lock', { size: 12 })) : null,
      h('span.desc', {}, r.description ?? ''),
      floor ? h('span.pill', {}, floor.id === store.floor ? tr("you are here") : trf("floor {0}", store.floors.indexOf(floor) + 1)) : r.pushedAt ? h('span.when', {}, timeAgo(r.pushedAt)) : null,
    );
    row.addEventListener('click', () => {
      if (adding) return;
      if (floor) {
        // Already a floor: the button takes you there.
        if (floor.id !== store.floor && !floor.cloning) {
          modal.close();
          opts.ride(floor.id);
        }
        return;
      }
      selected = r.name;
      renderAdd();
    });
    row.addEventListener('dblclick', () => {
      if (!floor) add(r.name);
    });
    return row;
  };

  const renderAdd = () => {
    // A view-only office (see shared/observer.ts) takes no new projects: its floors are herdr's workspaces.
    if (observing()) {
      addEl.replaceChildren();
      addBtn.classList.add('hidden');
      return;
    }
    if (!showAdd) {
      const open = h('button.ui-btn', { type: 'button' }, ...withIcon('plus', tr("Add a project")));
      open.addEventListener('click', () => {
        showAdd = true;
        needRepos();
        renderAdd();
        setTimeout(() => input.focus(), 0);
      });
      addEl.replaceChildren(open);
      addBtn.classList.add('hidden');
      return;
    }
    addBtn.classList.remove('hidden');
    const r = store.repos;
    const q = filter.trim().toLowerCase();
    const typed = normalizeRepo(filter);
    const matches = r.list.filter((x) => !q || x.name.toLowerCase().includes(q) || (x.description ?? '').toLowerCase().includes(q));
    const rows: HTMLElement[] = [];
    // owner/name that isn't in the list (someone else's public repository): offer it anyway.
    if (typed && !r.list.some((x) => sameRepo(x.name, typed))) rows.push(repoRow({ name: typed, private: false }));
    rows.push(...matches.slice(0, SHOWN).map(repoRow));
    if (!rows.length) rows.push(h('p.empty.ui-empty', { style: 'padding:10px' }, r.loading ? tr("Asking GitHub for your repositories…") : r.error ? '' : q ? tr("No matches") : tr("No repositories.")));
    if (matches.length > SHOWN) rows.push(h('p.empty.ui-empty', { style: 'padding:8px 10px' }, trf("…and {0} more", matches.length - SHOWN)));
    listEl.replaceChildren(...rows);
    const pick = choice();
    const change = store.me.admin ? h('button.ui-btn.sm.dir-change', { type: 'button' }, ...withIcon('folder', tr("Change folder"))) : null;
    change?.addEventListener('click', () => editDir(true));
    // While it clones: how far it's got (the office asks GitHub about it first).
    const on = addingFloor();
    const lines = adding
      ? [
          h('p.note.ui-note.busy', {}, icon('hourglass', { size: 13 }), on ? trf("Cloning {0} into {1}/{2}", on.repo ?? adding, store.projectsDir.dir, on.repo ?? adding) : trf("Asking GitHub about {0}…", adding)),
          on ? cloneBar(on.clone) : null,
          on ? h('p.note.ui-note', {}, [cloneStep(on.clone), on.clone?.detail].filter(Boolean).join('\u2003')) : null,
        ]
      : [change];
    statusEl.replaceChildren(...lines.filter((l): l is HTMLElement => !!l), ...[r.error, error].filter(Boolean).map((e) => h('p.err.ui-note.bad', {}, e)));
    addBtn.disabled = !!adding || !pick || store.floors.some((f) => sameRepo(f.repo, pick));
    addBtn.replaceChildren(...withIcon(adding ? 'hourglass' : 'arrow-up-down', adding ? tr("Cloning…") : pick ? trf("Add {0}", pick) : tr("Add floor")));
    input.disabled = !!adding;
    if (!built) {
      built = true;
      addEl.replaceChildren(
        h('h3', {}, setup && !store.floors.length ? tr("Pick your first project") : tr("Add a project")),
        h('div.repo-search', {}, input, refreshBtn),
        listEl,
        statusEl,
        dirEl,
      );
    }
  };

  /** The floor being added, once the office is cloning it (and after, when it's there). */
  const addingFloor = () => (adding ? store.floors.find((f) => sameRepo(f.repo, adding!)) : undefined);

  const add = (repo: string) => {
    if (adding) return;
    adding = repo;
    seen = false;
    error = '';
    renderAdd();
    net.send({ t: 'floor.add', repo });
    // The office went away before it started (a restart): don't wait forever.
    clearTimeout(startTimer);
    startTimer = window.setTimeout(() => {
      if (adding !== repo || seen) return;
      adding = null;
      error = trf("The office didn't start cloning {0} — try again", repo);
      renderAdd();
    }, START_MS);
  };

  /** Done waiting on the clone, one way or another. */
  const settle = (floor: string | undefined, why?: string) => {
    adding = null;
    clearTimeout(startTimer);
    if (floor) {
      modal.close();
      opts.ride(floor);
      return;
    }
    error = why ?? tr("The floor could not be added");
    renderAdd();
  };

  const onAdded = (msg: Extract<ServerMsg, { t: 'floor.added' }>) => {
    if (!adding || msg.repo !== adding) return false;
    settle(msg.error ? undefined : msg.floor, msg.error);
    return true;
  };

  /**
   * The floor list changed. The office answers the one who asked with floor.added, but if it
   * restarted mid-clone that answer went nowhere: the floor list still shows how it ended.
   */
  const checkAdding = () => {
    if (!adding) return;
    const f = addingFloor();
    if (f?.cloning) seen = true;
    else if (seen) settle(f?.id, trf("Cloning {0} stopped before it finished — add it again", adding));
  };
  addedWaiters.add(onAdded);

  input.addEventListener('input', () => {
    filter = input.value;
    // Typing something else drops the row that was picked, unless it's still what's typed.
    if (selected && !sameRepo(selected, normalizeRepo(filter))) selected = null;
    renderAdd();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    const q = filter.trim().toLowerCase();
    const matches = store.repos.list.filter((x) => !store.floors.some((f) => sameRepo(f.repo, x.name)) && (x.name.toLowerCase().includes(q) || (x.description ?? '').toLowerCase().includes(q)));
    const pick = choice() ?? (q && matches.length === 1 ? matches[0].name : undefined);
    if (pick) add(pick);
  });
  addBtn.addEventListener('click', () => {
    const pick = choice();
    if (pick) add(pick);
  });
  refreshBtn.addEventListener('click', () => {
    store.repos = { ...store.repos, loading: true, error: undefined };
    renderAdd();
    net.send({ t: 'floor.repos', refresh: true });
  });

  const el = h(
    'div.ui-window.elevator',
    { role: 'dialog', 'aria-label': tr("Elevator") },
    h('header.ui-titlebar', {}, icon(setup ? 'building' : 'arrow-up-down', { size: 18 }), h('h2', {}, setup ? tr("Welcome to Agent Office") : tr("Elevator"))),
    h('div.body.ui-body', {}, floorsEl, addEl),
    h('footer.ui-footer', {}, h('span.grow'), addBtn),
  );
  const unsubs = [store.on('floors', () => (checkAdding(), renderFloors(), renderAdd())), store.on('repos', renderAdd), store.on('projectsDir', () => (editDir(false), renderAdd())), store.on('floor', renderFloors), store.on('peers', renderFloors), store.on('me', () => (renderFloors(), renderAdd()))];
  const modal = openModal(el, {
    doing: tr("🛗 at the elevator"),
    // A stray click shouldn't lose the first-run panel; ✕ and Esc still close it.
    backdropCloses: !setup,
    onClose: () => {
      current = null;
      clearTimeout(startTimer);
      addedWaiters.delete(onAdded);
      for (const off of unsubs) off();
    },
  });
  current = modal;
  renderFloors();
  if (showAdd) needRepos();
  renderAdd();
  if (showAdd) setTimeout(() => input.focus(), 30);
}

// A new reply in the main conversation: the owl brings it. It sits on its perch until the main
// conversation's pane finishes a turn (herdr's status goes from working to done; nothing it said is
// read), then flies to you with a letter in its beak, hoots once, and a small envelope hangs over it. The
// call key opens the main conversation then, and once you close it the owl flies home. Nothing else ever
// hangs over it: no key cap and no words, by you with no letter either. What the call key does is the help
// window's to say (ui/help.ts).
// While the page is hidden or you're away (out, on the bike, smoking, away from the computer) it stays
// put, and comes when you're back if you haven't read it. Only the boss's own page sends for it: a page
// on this computer nobody signed in to, the overview (the timelapse's page) and a visitor get no letter,
// and see it fly to the boss's figure. With the boss on several pages, the one in front goes first: the
// focused page at once, any other visible one after as long as it has gone untouched, up to WAIT_MS; once
// one has sent for it, the rest count it read. The server passes on one reply a few seconds (owl.ts).
import * as THREE from 'three';
import type { WorkerStatus } from '../../../shared/protocol';
import type { AwayView } from '../../../shared/protocol/away';
import type { Ctx } from '../../core/context';
import { features } from '../../core/features';
import { visiting } from '../../shared/visitor';
import { store } from '../../state';
import { textSprite } from '../../world/toon';
import { isBoss } from '../away/policy';

/** Who this page is, for whether a reply comes to it. */
export interface NewsPage {
  /** A visitor: the visitor office, or one let in on the LAN. */
  visitor: boolean;
  /** The view from above (?overview): there to watch, nobody in it. */
  overview: boolean;
  /** Your name in the office. */
  name: string | undefined;
  /** What the office says about the boss being away: null while it doesn't keep track of them. */
  away: AwayView | null;
  /** The boss's name (AGENT_OFFICE_KING), '' with none. */
  king: string;
}

/** Whether this is the boss's own page: their name, not a visitor, not the overview. */
export function bossPage(p: NewsPage): boolean {
  if (p.visitor || p.overview) return false;
  return isBoss(p.away, p.name) || (!!p.king && !!p.name && p.name.trim() === p.king.trim());
}

/**
 * Whether there's a reply you haven't read: pure, so the tests can feed it statuses. Read is this page's
 * word for it: opening the main conversation here.
 */
export class OwlNews {
  unread = false;
  private worker = '';
  private last: WorkerStatus | undefined;

  /** The main conversation's worker and its status, each time they're sent: a turn just finished is a new reply. */
  see(workerId: string, status: WorkerStatus | undefined): void {
    // Another pane became the main conversation: where it stood is no reply.
    if (workerId !== this.worker) this.worker = workerId;
    else if (this.last === 'working' && status === 'done') this.unread = true;
    this.last = status;
  }

  read(): void {
    this.unread = false;
  }

  /** Whether the owl should set off with it now: there's one, this is the boss's page, you're here to see it, and the owl isn't on its way or by you already. */
  due(present: boolean, withYou: boolean, page: NewsPage): boolean {
    return this.unread && present && !withYou && bossPage(page);
  }
}

/** How high over the owl the envelope hangs (m). */
const OVER = 0.55;
/** The longest a visible page that isn't focused waits before sending for it (ms), so the boss's page in front goes first. */
const WAIT_MS = 3000;

/** How long a page waits before sending for the reply: none focused, else as long as it's gone untouched, up to WAIT_MS. */
const waitFor = (focused: boolean, untouchedMs: number): number => (focused ? 0 : Math.min(WAIT_MS, Math.max(0, untouchedMs)));

export interface NewsHooks {
  /** The owl is flying by you (not on its way, not with someone else). */
  besideYou(): boolean;
  /** The owl is on its way to you or by you. */
  withYou(): boolean;
  /** Sends it to you with the reply. */
  bring(): void;
}

export interface OwlNewsPart {
  readonly news: OwlNews;
  /** Each frame, with where the owl is drawn and whether it's here (in the office, standing for a main conversation): sends it when it's due, and shows the envelope over it. */
  tick(owl: THREE.Object3D, here: boolean): void;
}

export function installNews(ctx: Ctx, hooks: NewsHooks): OwlNewsPart {
  const news = new OwlNews();
  store.on('owl', () => {
    const v = store.owl;
    if (v) news.see(v.workerId, v.worker.status);
  });
  const myName = () => store.peers.get(store.you)?.name ?? store.profile.name;
  /** You're at the page and not away: what the boss's away status says, if you're the boss. */
  const present = () => {
    if (typeof document !== 'undefined' && document.hidden) return false;
    const a = store.away;
    return !(a && isBoss(a, myName()) && a.status.state !== 'here');
  };
  // The page's browser parts are looked for, not assumed: the tests install the owl outside a page.
  const overview = typeof location !== 'undefined' && new URLSearchParams(location.search).has('overview');
  const page = (): NewsPage => ({ visitor: visiting() || store.me.visitor === true, overview, name: myName(), away: store.away, king: features.king });
  const forYou = () => bossPage(page());
  /** The last key, click or scroll on this page (performance.now ms). */
  let touched = performance.now();
  if (typeof window.addEventListener === 'function')
    for (const e of ['keydown', 'pointerdown', 'wheel']) window.addEventListener(e, () => (touched = performance.now()), { capture: true, passive: true });
  const focused = () => typeof document === 'undefined' || document.hasFocus();
  /** Since when it has been due here (ms), or null. */
  let dueAt: number | null = null;
  // The boss's other page sent for it: it's theirs to read there, not brought again here.
  ctx.messages.on('peer.owlcall', (m) => {
    if (m.news && m.id !== store.you) news.read();
  });
  let envelope: THREE.Sprite | null = null;
  let hooted = false;

  return {
    news,
    tick(owl, here) {
      if (!forYou()) news.read();
      const now = performance.now();
      if (here && news.due(present(), hooks.withYou(), page())) {
        dueAt ??= now;
        if (now - dueAt >= waitFor(focused(), now - touched)) {
          dueAt = null;
          hooks.bring();
        }
      } else dueAt = null;
      const show = here && hooks.besideYou() && owl.visible;
      const letter = show && news.unread;
      // It hoots once as it gets to you with the letter.
      if (letter && !hooted) ctx.sound.owlHoot({ x: owl.position.x, y: owl.position.y, z: owl.position.z });
      hooted = letter || (hooted && news.unread);
      // The envelope, on a cream pill like the scene's other labels: drawn the first time it brings one, then shown and hidden.
      if (letter && !envelope) {
        envelope = textSprite('', { bg: 'surface', size: 34, icon: 'mail' });
        ctx.scene.add(envelope);
      }
      if (envelope) {
        envelope.visible = letter;
        envelope.position.set(owl.position.x, owl.position.y + OVER, owl.position.z);
      }
    },
  };
}

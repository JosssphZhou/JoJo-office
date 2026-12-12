import type { ClientMsg, ServerMsg } from '../shared/protocol';
import { OBSERVER_NOTICE, OBSERVER_NOTICE_EVERY, observerVerdict } from '../shared/observer';
import { lastFloor, store, type Profile, type Spot } from './state';
import { observing } from './shared/hiring';
import { VISITOR_NOTICE, VISITOR_NOTICE_EVERY, visitorVerdict } from '../shared/visitor';
import { visiting } from './shared/visitor';

type Handler = (msg: ServerMsg) => void;

/** The sign-in page, coming back to the 2D view or overview afterwards if that's where you are (see login.ts). */
export function loginUrl(): string {
  const query = new URLSearchParams();
  if (location.pathname === '/lite') query.set('next', '/lite');
  else if (new URLSearchParams(location.search).has('overview')) query.set('next', '/?overview');
  const mode = new URLSearchParams(location.search).get('tb');
  if (mode === '0' || mode === '1') query.set('tb', mode);
  return `/login${query.size ? `?${query}` : ''}`;
}

export class Net {
  private ws: WebSocket | null = null;
  private handlers: Handler[] = [];
  private sentHandlers = new Set<(msg: ClientMsg) => void>();
  private statusHandlers: ((up: boolean) => void)[] = [];
  private retry = 0;
  private closedByUs = false;
  /** The server is restarting on purpose: retry every second instead of backing off. */
  private restartExpected = false;
  up = false;

  constructor(
    private profile: () => Profile,
    /** Where you are (or were, before this page), to be put back in the same spot. */
    private where: () => Spot | null,
    /** On the 2D view: in the office without standing anywhere in it (see PeerInfo.lite). */
    private lite = false,
  ) {}

  onMessage(h: Handler) {
    this.handlers.push(h);
  }

  /** Local actions that passed the existing mode gates and reached the open socket. */
  onSent(h: (msg: ClientMsg) => void): () => void {
    this.sentHandlers.add(h);
    return () => { this.sentHandlers.delete(h); };
  }

  onStatus(h: (up: boolean) => void) {
    this.statusHandlers.push(h);
  }

  connect() {
    const { name, color, look } = this.profile();
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const q = new URLSearchParams({ name, color, skin: String(look.skin), hair: String(look.hair), style: String(look.style) });
    // Back to the floor you were on (after a reload or a restart), in the spot you were in there.
    const floor = store.floor ?? lastFloor();
    if (floor) q.set('floor', floor);
    if (this.lite || new URLSearchParams(location.search).has('overview')) q.set('lite', '1');
    if (look.outfit) q.set('outfit', look.outfit);
    if (look.suit) q.set('suit', look.suit);
    if (look.wear) q.set('wear', JSON.stringify(look.wear));
    const at = this.where();
    if (floor && at?.floor === floor) {
      for (const k of ['x', 'y', 'z'] as const) q.set(k, at[k].toFixed(2));
      q.set('rotY', at.facing.toFixed(3));
    }
    const ws = new WebSocket(`${proto}://${location.host}/ws?${q}`);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.up = true;
      this.statusHandlers.forEach((h) => h(true));
    };
    ws.onmessage = (ev) => {
      let msg: ServerMsg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      for (const h of this.handlers) h(msg);
    };
    ws.onclose = async () => {
      if (this.ws !== ws) return;
      this.up = false;
      this.statusHandlers.forEach((h) => h(false));
      if (this.closedByUs) return;
      // Session expired? Go back to the door.
      try {
        const res = await fetch('/api/whoami', { cache: 'no-store' });
        if (res.status === 401) {
          location.href = loginUrl();
          return;
        }
      } catch {
        // offline; keep retrying
      }
      const delay = this.restartExpected ? 1000 : Math.min(8000, 500 * 2 ** this.retry++);
      setTimeout(() => this.connect(), delay);
    };
  }

  expectRestart() {
    this.restartExpected = true;
  }

  /** When the notice that this is a view-only office last showed (see send). */
  private noticeAt = 0;

  send(msg: ClientMsg) {
    // In a herdr observer the server refuses employee actions anyway: don't send them, and say so at most once in a while.
    // The visitor office is stricter still (shared/visitor.ts): its server has no handler for anything else.
    const gate = visiting() ? { verdict: visitorVerdict(msg.t), notice: VISITOR_NOTICE, every: VISITOR_NOTICE_EVERY } : observing() ? { verdict: observerVerdict(msg.t), notice: OBSERVER_NOTICE, every: OBSERVER_NOTICE_EVERY } : undefined;
    if (gate && gate.verdict !== 'allow') {
      if (gate.verdict === 'refuse' && Date.now() - this.noticeAt >= gate.every) {
        this.noticeAt = Date.now();
        for (const h of this.handlers) h({ t: 'toast', text: gate.notice, level: 'warn' });
      }
      return;
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
      for (const h of this.sentHandlers) h(msg);
    }
  }
}

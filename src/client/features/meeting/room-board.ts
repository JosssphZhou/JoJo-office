// What is drawn on the review desk's screen while the office watches herdr (see room.ts): the review at
// the desk (which round, where it stands, what blocks it, how each round came out), or the reviews
// under way. Quiet surfaces, ink text, color only for where a review stands.
import * as THREE from 'three';
import { tr, trf } from '../../i18n';
import type { RoomMeeting, RoomState } from '../../../shared/meeting-room';
import { LOBBY_FLOOR, clockText, elapsed, issuesText, phaseText, phaseTone, roleText, roomView, roundOutcome, roundText, sinceOf, tally, type RoomOn, type Tone } from './room-logic';

export const FONT = '"PingFang SC", "SF Pro Text", -apple-system, BlinkMacSystemFont, "Noto Sans SC", system-ui, sans-serif';
const MONO = '"SF Mono", ui-monospace, Menlo, monospace';
export const INK = '#1a1a1f';
export const MUTED = '#6f6f78';
const FAINT = '#a0a0a8';
export const HAIR = '#e7e7ea';
export const PAPER = '#fbfbfc';
/** Each tone's own color, and the pale one behind it in a chip. */
export const TONES: Record<Tone, { fg: string; bg: string }> = {
  info: { fg: '#2563d9', bg: '#e8f0fe' },
  warning: { fg: '#9a6a14', bg: '#f8eed9' },
  danger: { fg: '#cf3347', bg: '#fbe6e9' },
  success: { fg: '#1f8a63', bg: '#e2f4ec' },
  neutral: { fg: MUTED, bg: '#efeff1' },
};

export interface BoardWords {
  /** The floor whose room this is (null before the office says). */
  floor: string | null;
  /** A floor's name, for the lobby's list of the whole building. */
  floorName(id: string | undefined): string;
}

export function canvasTexture(w: number, h: number) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return { canvas, g: canvas.getContext('2d')!, texture };
}

const CLOSING = /^[）)」』】》〉，。、；：！？,.;:!?]$/;

/** Breaks `text` into at most `most` lines no wider than `maxW` (a word of Latin letters or digits stays whole where it can); the last ends in … when there was more. */
export function lines(g: CanvasRenderingContext2D, text: string, maxW: number, most: number): string[] {
  const out: string[] = [];
  let cur = '';
  const tokens = text.match(/[A-Za-z0-9#_./:@-]+|\s+|./gu) ?? [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (!cur && /^\s+$/.test(t)) continue;
    // A closing mark stays with what it closes, a little over the edge rather than alone on the next line.
    if (g.measureText(cur + t).width <= maxW || (cur && CLOSING.test(t))) {
      cur += t;
      continue;
    }
    if (out.length === most - 1) {
      // No room for the rest: cut this line to fit with its …
      let last = cur + t;
      while (last.length > 1 && g.measureText(`${last}…`).width > maxW) last = last.slice(0, -1);
      out.push(`${last.trimEnd()}…`);
      return out;
    }
    if (cur) out.push(cur.trimEnd());
    // A token wider than a line on its own is cut where the line ends.
    cur = t;
    while (g.measureText(cur).width > maxW && cur.length > 1) {
      let cut = cur.length - 1;
      while (cut > 1 && g.measureText(cur.slice(0, cut)).width > maxW) cut--;
      out.push(cur.slice(0, cut));
      cur = cur.slice(cut);
      if (out.length === most) return out;
    }
  }
  if (cur.trim()) out.push(cur.trimEnd());
  return out;
}

/** One line, cut to `maxW` with … */
export const line = (g: CanvasRenderingContext2D, text: string, maxW: number): string => lines(g, text, maxW, 1)[0] ?? '';

function pill(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string) {
  g.fillStyle = fill;
  g.beginPath();
  g.roundRect(x, y, w, h, h / 2);
  g.fill();
}

/** A chip saying where a review stands; returns its width. `y` is its top. */
export function chip(g: CanvasRenderingContext2D, x: number, y: number, text: string, tone: Tone, size: number): number {
  g.font = `600 ${size}px ${FONT}`;
  const w = g.measureText(text).width + size * 1.3;
  const h = size * 1.72;
  pill(g, x, y, w, h, TONES[tone].bg);
  g.fillStyle = TONES[tone].fg;
  g.textBaseline = 'middle';
  g.fillText(text, x + size * 0.65, y + h / 2 + size * 0.04);
  g.textBaseline = 'alphabetic';
  return w;
}

/** The verdict board on the meeting room's back wall. */
export class RoomBoardTexture {
  readonly texture: THREE.CanvasTexture;
  private canvas: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;

  constructor() {
    const c = canvasTexture(1800, 600);
    this.canvas = c.canvas;
    this.g = c.g;
    this.texture = c.texture;
  }

  render(state: RoomState, words: BoardWords) {
    const { g } = this;
    const W = this.canvas.width;
    const H = this.canvas.height;
    g.fillStyle = PAPER;
    g.fillRect(0, 0, W, H);
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    if (!state.on) this.plain(tr('Review desk'), tr('Task folders not connected'));
    else {
      const view = roomView(state, words.floor);
      if (state.replay) {
        // A moment being shown again says so, in the corner.
        g.font = `500 26px ${MONO}`;
        g.fillStyle = FAINT;
        g.textAlign = 'right';
        g.fillText(trf('Replay {0}', clockText(state.now, Date.now())), W - 60, H - 44);
        g.textAlign = 'left';
      }
      if (view.table) this.meeting(state, view.table, view.also.length);
      else this.list(state, view.also, view.recent, words);
    }
    this.texture.needsUpdate = true;
  }

  /** A title and a line under it, for a room with nothing to show. */
  private plain(title: string, sub = '') {
    const { g } = this;
    const W = this.canvas.width;
    const H = this.canvas.height;
    g.textAlign = 'center';
    g.fillStyle = INK;
    g.font = `600 84px ${FONT}`;
    g.fillText(title, W / 2, H / 2 - 6);
    if (sub) {
      g.fillStyle = MUTED;
      g.font = `400 40px ${FONT}`;
      g.fillText(sub, W / 2, H / 2 + 72);
    }
    g.textAlign = 'left';
  }

  /** The review at the table: what it is of, where it stands and what blocks it on the left, round by round on the right. */
  private meeting(state: RoomOn, m: RoomMeeting, also: number) {
    const { g } = this;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const pad = 64;
    const split = 1236;
    const last = m.rounds[m.rounds.length - 1];
    g.font = `500 34px ${FONT}`;
    g.fillStyle = MUTED;
    g.fillText(line(g, `${tr('Review desk')}\u2003${m.task}`, split - pad * 2), pad, 88);
    g.font = `600 88px ${FONT}`;
    g.fillStyle = INK;
    let y = 198;
    const title = lines(g, m.title, split - pad * 2, 2);
    for (const l of title) {
      g.fillText(l, pad, y);
      y += 104;
    }
    // Where it stands, how long it has, and how many problems the last report says block it.
    const top = y - 62;
    const x = pad + chip(g, pad, top, phaseText(m.phase), phaseTone(m.phase), 44) + 28;
    g.font = `500 40px ${FONT}`;
    g.fillStyle = MUTED;
    const facts = [roundText(m.round), elapsed(state.now - sinceOf(m)), issuesText(last)].filter(Boolean).join('\u2003');
    g.fillText(line(g, facts, split - pad - x), x, top + 53);
    y = top + 140;
    const showIssues = m.phase === 'failed' || m.phase === 'blocked' || m.phase === 'rework';
    if (showIssues && last) {
      g.font = `400 38px ${FONT}`;
      for (const issue of last.issues) {
        if (y > H - 88) break;
        g.fillStyle = TONES.danger.fg;
        g.beginPath();
        g.arc(pad + 9, y - 13, 7, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = INK;
        g.fillText(line(g, issue, split - pad * 2 - 38), pad + 38, y);
        y += 58;
      }
    }
    // Who is in it, along the bottom.
    const people = m.seats.map((s) => `${roleText(s.role)} ${s.name}`).join('   ');
    g.font = `400 30px ${FONT}`;
    g.fillStyle = FAINT;
    g.fillText(line(g, also > 0 ? `${trf('Also in progress: {0}', also)}   ${people}` : people, split - pad * 2), pad, H - 44);

    // Round by round: the last five.
    g.fillStyle = HAIR;
    g.fillRect(split, 56, 2, H - 112);
    const shown = m.rounds.slice(-5);
    const rx = split + 56;
    let ry = 132;
    g.font = `500 34px ${FONT}`;
    g.fillStyle = MUTED;
    g.fillText(m.rounds.length > shown.length ? trf('Rounds · last {0} of {1}', shown.length, m.rounds.length) : tr('Rounds'), rx, 88);
    for (const r of shown) {
      const out = roundOutcome(r);
      const tone = TONES[out.tone];
      const open = r.reportAt === undefined;
      g.beginPath();
      g.arc(rx + 14, ry + 26, 13, 0, Math.PI * 2);
      if (open) {
        g.lineWidth = 5;
        g.strokeStyle = tone.fg;
        g.stroke();
      } else {
        g.fillStyle = tone.fg;
        g.fill();
      }
      // A line down to the next round.
      if (r !== shown[shown.length - 1]) {
        g.fillStyle = HAIR;
        g.fillRect(rx + 12.5, ry + 46, 3, 44);
      }
      g.font = `500 40px ${FONT}`;
      g.fillStyle = INK;
      g.fillText(roundText(r.n), rx + 50, ry + 40);
      const nw = g.measureText(roundText(r.n)).width;
      g.font = `600 40px ${FONT}`;
      g.fillStyle = tone.fg;
      g.fillText(out.text, rx + 50 + nw + 22, ry + 40);
      ry += 90;
    }
  }

  /** No meeting at the table: the reviews still going (the lobby's view of the building), then the day's verdicts. */
  private list(state: RoomOn, live: readonly RoomMeeting[], recent: readonly RoomMeeting[], words: BoardWords) {
    const { g } = this;
    const W = this.canvas.width;
    const pad = 64;
    const wide = !words.floor || words.floor === LOBBY_FLOOR;
    if (!live.length && !recent.length) return this.plain(tr('No review in session'));
    g.font = `600 60px ${FONT}`;
    g.fillStyle = INK;
    const head = live.length ? tr('Reviews in progress') : tr('No review in session');
    g.fillText(head, pad, 112);
    if (recent.length) {
      // What the day brought, beside the heading.
      const t = tally(recent);
      const hw = g.measureText(head).width;
      g.font = `400 32px ${FONT}`;
      g.fillStyle = MUTED;
      g.textAlign = 'right';
      g.fillText(line(g, `${trf('{0} reviews in the last 24 hours', recent.length)}\u2003${trf('{0} passed · {1} failed', t.passed, t.failed)}`, W - pad * 2 - hw - 48), W - pad, 108);
      g.textAlign = 'left';
    }
    // A row each: where it stands, what it is of, and on the right which floor, which round and when.
    let y = 216;
    for (const m of [...live, ...recent].slice(0, 4)) {
      g.fillStyle = HAIR;
      g.fillRect(pad, y - 64, W - pad * 2, 2);
      const cw = chip(g, pad, y - 44, phaseText(m.phase), phaseTone(m.phase), 34);
      const meta = [wide ? words.floorName(m.floor) : '', roundText(m.round), m.live ? elapsed(state.now - sinceOf(m)) : clockText(sinceOf(m), state.now)].filter(Boolean).join('\u2003');
      g.font = `400 32px ${FONT}`;
      g.fillStyle = MUTED;
      const mw = g.measureText(meta).width;
      g.textAlign = 'right';
      g.fillText(meta, W - pad, y);
      g.textAlign = 'left';
      g.font = `500 40px ${FONT}`;
      g.fillStyle = INK;
      g.fillText(line(g, m.title, W - pad * 2 - cw - mw - 64), pad + cw + 28, y + 2);
      y += 100;
    }
  }
}

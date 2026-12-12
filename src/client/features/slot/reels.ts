// The dispatcher machine's screen: three reels (the model, the project, the task's name) over the last three
// dispatches (each dispatch is written once: on the reels while it is on, in the list after), painted on a 512×384 canvas in the game look (look.ts): a cream card
// with a thick cocoa outline and a step of shadow under it. Idle, the reels show a letter, the owl and a ticket,
// and the line says to post a letter. Nothing here knows about three.js: `paintScreen` draws what it is given, and
// `screenKey` says whether that would look different from last time.
import { tr } from '../../i18n';
import { sceneWidth } from '../../world/scene-text';
import { fit, iconOf, shortModel, unknownModel, wrap, type Entry } from './logic';
import { LOOK, card, drawIdle, IDLE_ICONS, roundFont, text } from './look';

export const W = 512;
export const H = 384;
/** When each reel stops after the lever is pulled, when the lights stop flashing, and how long the result stays up (ms). */
export const REEL_STOPS = [1300, 1900, 2500] as const;
export const LAND_END = 3300;
export const SHOW_MS = 9000;
/** How many of the last dispatches are listed under the reels. */
export const LISTED = 3;

/** The models a reel can land on, as 12×12 pixel icons (drawn to match the pixel office). */
const ICONS: { color: string; art: string[] }[] = [
  { color: '#10A37F', art: ['.....##.....', '..#..##..#..', '...#....#...', '....####....', '...######...', '##.######.##', '##.######.##', '...######...', '....####....', '...#....#...', '..#..##..#..', '.....##.....'] },
  { color: '#3aa8d8', art: ['....####....', '..####......', '.####.......', '.###........', '####........', '####........', '####........', '####........', '.###........', '.####.......', '..####......', '....####....'] },
  { color: '#D97757', art: ['.....##.....', '.#...##...#.', '..#..##..#..', '...#.##.#...', '....####....', '############', '############', '....####....', '...#.##.#...', '..#..##..#..', '.#...##...#.', '.....##.....'] },
  { color: '#4285F4', art: ['.....##.....', '.....##.....', '....####....', '....####....', '...######...', '############', '############', '...######...', '....####....', '....####....', '.....##.....', '.....##.....'] },
  { color: '#2b2d42', art: ['...######..#', '..#......##.', '.#......#.#.', '#......#..#.', '#.....#...#.', '#....#....#.', '#...#.....#.', '#..#......#.', '.##......#..', '##......#...', '#.######....', '............'] },
];

function drawIcon(g: CanvasRenderingContext2D, i: number, x: number, y: number, size: number) {
  const ic = ICONS[((i % ICONS.length) + ICONS.length) % ICONS.length];
  const px = size / 12;
  g.fillStyle = ic.color;
  ic.art.forEach((row, ry) => {
    for (let rx = 0; rx < 12; rx++) if (row[rx] === '#') g.fillRect(x + rx * px, y + ry * px, Math.ceil(px), Math.ceil(px));
  });
}

export interface ScreenState {
  /** Whether there is a log or a book to read. Without one the reels do not turn. */
  connected: boolean;
  /** Whether a letter can be posted here (features.mailbox): idle, the screen says to post one. */
  mailbox: boolean;
  /** The dispatch on the reels now; null while idle, when the reels show their pictures. */
  shown: Entry | null;
  /** Milliseconds since the lever was pulled for `shown`; Infinity when it is not spinning. */
  t: number;
  now: number;
  /** The last dispatches, newest first. */
  history: readonly Entry[];
  /** A line to say instead of what it's doing (a hand-back, the jackpot); empty for none. */
  banner: string;
  /** The jackpot lights: the whole screen flashes gold. */
  jackpot: boolean;
}

/** Everything the screen shows, as a string: equal strings paint equal pictures. */
export function screenKey(s: ScreenState): string {
  const spinning = REEL_STOPS.map((stop) => s.t < stop).join();
  const frame = s.t < LAND_END || s.jackpot ? Math.floor(s.now / 70) : 'still';
  const rows = s.history.slice(0, LISTED + 1).map((e) => `${e.key}|${e.ts}|${e.model}|${e.target}|${e.task}|${e.stage ?? ''}`).join('\n');
  const pool = [...new Set(s.history.flatMap((e) => [e.project, e.task]))].join('|');
  const shown = s.shown ? `${s.shown.model}|${s.shown.project}|${s.shown.task}` : '';
  return [s.connected, s.mailbox, spinning, frame, shown, rows, pool, s.banner, s.jackpot].join('#');
}

type Cell = { model: string; project: string; task: string };
const MODELS = ['gpt', 'luna', 'claude', 'gemini', 'grok'];

/** One reel's window showing `e`: the model's icon and name, or the project or the task in the biggest letters that fit. No `e`: the reel's idle picture. */
function cell(g: CanvasRenderingContext2D, reel: number, x: number, y: number, w: number, h: number, e: Cell | undefined, rolling: boolean) {
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  if (!e) {
    drawIdle(g, IDLE_ICONS[reel], x + w / 2, y + h / 2 + 10, 74);
    return;
  }
  const measure = (s: string) => sceneWidth(g, s);
  if (reel === 0) {
    const icon = iconOf(e.model);
    if (icon >= 0) drawIcon(g, icon, x + w / 2 - 30, y + h / 2 - 58, 60);
    g.font = roundFont(900, 24);
    const lines = wrap(measure, unknownModel(e.model) ? tr('Not reported') : shortModel(e.model), w - 16, 2);
    lines.forEach((l, i) => text(g, l, x + w / 2, y + h / 2 + 36 + i * 26 - (lines.length - 1) * 13, LOOK.cocoa));
    return;
  }
  const word = reel === 1 ? e.project : e.task;
  if (!word) {
    drawIdle(g, IDLE_ICONS[reel], x + w / 2, y + h / 2 + 10, 74);
    return;
  }
  // The biggest letters it fits in without cutting a word; at the smallest size a long word is cut.
  const sizes = rolling ? [26] : [32, 28, 24, 21, 18];
  for (const size of sizes) {
    g.font = roundFont(900, size);
    const last = size === sizes[sizes.length - 1];
    // Two lines at most, broken between words (积压 stays together), with an ellipsis when it doesn't fit.
    const lines = wrap(measure, word, w - 18, 2, last);
    // Nor one character left alone on a line of its own (投信测 / 试): a size smaller keeps the word together.
    const orphan = lines.length > 1 && [...lines[lines.length - 1]].length === 1;
    if (lines.length && (last || (!lines[lines.length - 1].endsWith('…') && !orphan))) {
      const top = y + 30 + (h - 30 - lines.length * (size + 6)) / 2 + (size + 6) / 2;
      lines.forEach((l, i) => text(g, l, x + w / 2, top + i * (size + 6), LOOK.cocoa));
      return;
    }
  }
}

/** The line under the reels: a hand-back or the jackpot, or while idle what to do. Nothing while a dispatch is on the reels: they say it. */
export function statusLine(s: ScreenState): string {
  if (s.banner) return s.banner;
  if (s.connected && s.shown) return '';
  if (s.mailbox) return tr('Post a letter for the owl');
  return s.connected ? tr('Waiting for dispatch') : tr('Not connected');
}

export function paintScreen(g: CanvasRenderingContext2D, s: ScreenState) {
  g.clearRect(0, 0, W, H);
  const flash = s.jackpot && Math.floor(s.now / 140) % 2 === 0;
  card(g, 6, 6, W - 12, H - 22, 26, flash ? LOOK.gold : LOOK.cream, 8, 10);
  const spinning = REEL_STOPS.map((stop) => s.t < stop);
  const labels = [tr('Model'), tr('Project'), tr('Task')];
  const shown = s.connected ? s.shown : null;
  // What a rolling reel passes: every icon for the model, and what the last dispatches had for the other two, so it looks like it is choosing among them.
  const pool = [0, 1, 2].map((r): (Cell | undefined)[] => {
    if (r === 0) return MODELS.map((model) => ({ model, project: '', task: '' }));
    const words = [...new Set(s.history.map((e) => (r === 1 ? e.project : e.task)).filter(Boolean))];
    return words.length ? words.map((w) => ({ model: '', project: r === 1 ? w : '', task: r === 2 ? w : '' })) : [undefined];
  });
  // The ones before the dispatch on the reels (that one is written there). With nothing listed, the reels and the line take the room.
  const rows = s.connected ? s.history.filter((e) => !(s.shown && e.key === s.shown.key && e.ts === s.shown.ts)).slice(0, LISTED) : [];
  const RY = 26;
  const pill = statusLine(s);
  const RH = rows.length ? 168 : pill ? 222 : 316;
  const lineY = rows.length ? 210 : 274;
  for (let r = 0; r < 3; r++) {
    const x = 26 + r * 158;
    const w = 144;
    const landed = s.t >= REEL_STOPS[r] && s.t < REEL_STOPS[r] + 260;
    card(g, x, RY, w, RH, 18, '#fffdf8', 6, 6, landed ? LOOK.coral : LOOK.cocoa);
    g.save();
    g.beginPath();
    g.roundRect(x + 3, RY + 3, w - 6, RH - 6, 15);
    g.clip();
    if (s.connected && spinning[r]) {
      // Rolling past: two cells at a time, sliding down, a little blurred by speed.
      const rows = pool[r];
      const roll = (s.now / 60 + r * 1.7) % rows.length;
      const i = Math.floor(roll);
      const off = (roll - i) * RH;
      g.globalAlpha = 0.7;
      cell(g, r, x, RY + off - RH, w, RH, rows[i], true);
      cell(g, r, x, RY + off, w, RH, rows[(i + 1) % rows.length], true);
      g.globalAlpha = 1;
    } else {
      cell(g, r, x, RY, w, RH, shown ?? undefined, false);
    }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = roundFont(800, 16);
    text(g, labels[r], x + w / 2, RY + 18, LOOK.muted);
    g.restore();
  }

  // The line under the reels, in a pill of its own, when there is one.
  g.font = roundFont(900, 27);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const measure = (t: string) => sceneWidth(g, t);
  const line = fit(measure, pill, W - 76);
  if (line) {
    const pillW = Math.min(W - 44, measure(line) + 44);
    card(g, (W - pillW) / 2, lineY, pillW, 44, 22, s.mailbox && !s.shown && !s.banner ? LOOK.butter : LOOK.paper, 5, 4);
    text(g, line, W / 2, lineY + 22, LOOK.cocoa);
  }

  // The last three dispatches: the task's name on the left, who took it on the right.
  const top = 274;
  const rowH = 29;
  rows.forEach((e, i) => {
    const y = top + i * rowH + rowH / 2;
    const dot = e.stage === 'merged' ? LOOK.sky : e.stage === 'returned' ? LOOK.mint : LOOK.coral;
    g.fillStyle = dot;
    g.beginPath();
    g.arc(32, y, 6, 0, Math.PI * 2);
    g.fill();
    g.lineWidth = 2.5;
    g.strokeStyle = LOOK.cocoa;
    g.stroke();
    g.textBaseline = 'middle';
    g.font = roundFont(700, 18);
    const who = fit(measure, e.target, 150);
    const whoW = measure(who);
    g.textAlign = 'right';
    text(g, who, W - 30, y, LOOK.muted);
    g.font = roundFont(800, 20);
    g.textAlign = 'left';
    text(g, fit(measure, e.task, W - 30 - whoW - 66), 48, y, LOOK.cocoa);
    if (i < rows.length - 1) {
      g.strokeStyle = LOOK.line;
      g.lineWidth = 2;
      g.setLineDash([6, 6]);
      g.beginPath();
      g.moveTo(26, y + rowH / 2);
      g.lineTo(W - 26, y + rowH / 2);
      g.stroke();
      g.setLineDash([]);
    }
  });
}

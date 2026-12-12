// How the text and signs in the 3D scene look: the game palette's colors, font and icons on a canvas. The window styles
// (ui/kit/theme.css, styles/palette.css) are CSS variables, which a canvas can't read once and for all, so the values are
// copied here and tests/scene-text.test.ts checks they still match the stylesheets. Signs are cream paper or toy colors
// with a cocoa outline and a solid ledge under them, the same as the HUD.
import type { IconName } from '../ui/kit/icons';
import { drawIcon } from './scene-icon';

/** `--ui-font` (ui/kit/type.css). The sizes and weights are in scene-type.ts. */
export const SCENE_FONT = "'Fredoka', 'Yuanti SC', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei UI', 'Microsoft YaHei', 'Noto Sans SC', 'Noto Sans CJK SC', system-ui, sans-serif";
export const sceneFont = (weight: number, px: number) => `${weight} ${px}px ${SCENE_FONT}`;

/** The values of theme.css's `--ui-*` names (first group) and of palette.css's `--game-*` names (second group). */
export const SCENE = {
  surface: '#fff3dc',
  sunken: '#fbe6c2',
  raise: '#f3d4a2',
  ink: '#4a3426',
  muted: '#7a5a45',
  faint: '#80614b',
  edge: '#4a3426',
  primary: '#74c447',
  primaryText: '#4a3426',
  success: '#2f7a1f',
  successBg: '#def3cf',
  warning: '#8a5e00',
  warningBg: '#fff0c2',
  danger: '#962631',
  dangerBg: '#ffd9db',
  info: '#1f6e9f',
  infoBg: '#d8eefb',

  cocoa: '#4a3426',
  wood: '#a8622f',
  leaf: '#74c447',
  sky: '#5cb8ea',
  sun: '#ffc93c',
  berry: '#c93a46',
  grape: '#6f50bd',
  stone: '#cfc4b6',
  paper: '#fffaf0',
  /** The darker band along the bottom of the hint bar's key cap (styles/hud.css `.hint .key`, written there as it is). */
  keyBand: '#2e1f16',
  /** A room's or a board's sign: dark wood with white letters, the bottom and side of the board showing. */
  sign: '#3a281c',
  signSide: '#1f150e',
} as const;

/** A label's colors: what it's filled with, the ink on it, and its outline. */
export interface Tone {
  fill: string;
  ink: string;
  edge: string;
}

const toy = (fill: string, ink = '#ffffff'): Tone => ({ fill, ink, edge: SCENE.cocoa });

export const TONES = {
  /** A name, a bubble: cream paper. */
  surface: { fill: SCENE.surface, ink: SCENE.ink, edge: SCENE.edge },
  /** Something that has stepped back: asleep, stopped, a line of small print. */
  quiet: toy(SCENE.stone, SCENE.ink),
  /** A worker's name: a small cream sign with the cocoa outline, bold ink. */
  primary: { fill: SCENE.surface, ink: SCENE.ink, edge: SCENE.cocoa },
  success: toy(SCENE.leaf, SCENE.ink),
  warning: toy(SCENE.sun, SCENE.ink),
  danger: { fill: SCENE.dangerBg, ink: SCENE.danger, edge: SCENE.cocoa },
  info: toy(SCENE.sky, SCENE.ink),
  /** Asking for you: solid red with white on it, so it is the first thing seen from across the room. */
  alert: toy(SCENE.berry),
  /** A sign for a room, an area or a board: dark, with big white letters, drawn as a board with thickness. */
  sign: { fill: SCENE.sign, ink: '#ffffff', edge: SCENE.signSide },
} satisfies Record<string, Tone>;
export type ToneName = keyof typeof TONES;

/** The cartoon colors the labels used to be given, and the tone each one means now. Anything else keeps its color with a hairline. */
const LEGACY: Record<string, ToneName> = {
  '#2b2d42': 'sign',
  '#1d1d1d': 'sign',
  '#fffaf3': 'surface',
  '#ffffff': 'surface',
  '#e9ecef': 'quiet',
  '#adb5bd': 'quiet',
  '#6c757d': 'quiet',
  '#ffec99': 'warning',
  '#ffd166': 'warning',
  '#ffb703': 'warning',
  '#caffbf': 'success',
  '#9ef01a': 'success',
  '#06d6a0': 'success',
  '#ffd6e0': 'danger',
  '#ffc2d1': 'danger',
  '#ef476f': 'alert',
  '#8ecae6': 'info',
  '#bde0fe': 'info',
  // The outline of a pull request: GitHub's open green, and the PR board's merged purple.
  '#2da44e': 'success',
  '#9d4edd': 'info',
};

/** The tone a color means, when it is a tone's name or one of the old cartoon colors. */
export function knownTone(color: string | undefined): ToneName | undefined {
  if (!color) return undefined;
  return color in TONES ? (color as ToneName) : LEGACY[color.toLowerCase()];
}

/** The tone for a color a caller still names the old way (or a tone's name); a color it doesn't know keeps its fill. */
export function toneFor(bg: string | undefined, fallback: ToneName = 'surface'): Tone {
  if (!bg) return TONES[fallback];
  const known = knownTone(bg);
  return known ? TONES[known] : { fill: bg, ink: SCENE.ink, edge: SCENE.edge };
}

/** What an emoji becomes. `null` is plain words with nothing in its place. The names are in docs/界面设计.md. */
const EMOJI_ICON: Record<string, IconName | null> = {
  '✅': 'circle-check', '✔': 'check', '⚠': 'triangle-alert', '🚫': 'ban', '⛔': 'octagon-x', '🔇': 'volume-x', '🔈': 'volume-1', '🔊': 'volume-2',
  '🎙': 'mic', '🎤': 'mic', '💤': 'moon', '⌨': 'keyboard', '🙋': 'hand', '✋': 'hand', '🤖': 'bot', '💬': 'message-square', '🤝': 'handshake',
  '📋': 'clipboard-list', '📌': 'pin', '🔀': 'git-pull-request', '🌿': 'branch', '🎉': 'party-popper', '🛗': 'arrow-up-down', '🏎': 'car',
  '🚧': 'construction', '🏗': 'construction', '🏢': 'building', '👥': 'users', '🎯': 'target', '💸': 'coins', '🖥': 'monitor', '💻': 'laptop',
  '✏': 'pencil', '📝': 'square-pen', '🪧': 'signpost', '🌐': 'globe', '🏆': 'trophy', '📚': 'library', '🔔': 'bell', '🔕': 'bell-off',
  '📁': 'folder', '☕': 'coffee', '🔑': 'key-round', '🕹': 'joystick', '🎵': 'music', '📱': 'smartphone', '🔥': 'flame', '🔨': 'hammer',
  '📄': 'file-text', '🎬': 'clapperboard', '🗑': 'trash', '🔄': 'refresh', '🐶': 'dog', '🐱': 'cat', '🔍': 'search', '🎲': 'dices', '🎰': 'dices',
  '🚪': 'log-out', '🔒': 'lock', '⏹': 'stop', '📦': 'package', '🏁': 'flag', '➕': 'plus', '📥': 'download', '👤': 'user', '🧑': 'user',
  '📖': 'book-open', '🧍': 'user-round', '🪑': 'armchair', '📺': 'tv', '💣': 'bomb', '🚒': 'siren', '🐚': 'shell', '👷': 'hard-hat',
  '🪓': 'axe', '🏠': 'house', '🕰': 'clock', '⏱': 'timer', '📣': 'megaphone', '🔁': 'repeat', '🎧': 'headphones', '📻': 'radio', '🛠': 'wrench',
  '🎥': 'video', '👀': 'eye', '🌀': 'rotate-cw', '⏳': 'hourglass', '🍸': 'martini', '✨': 'sparkles', '🏷': 'tag',
  '🍺': 'martini', '⬆': 'arrow-up', '⬇': 'arrow-down', '🪜': 'arrow-up-down', '📜': 'file-text', '🗣': 'megaphone', '🧭': 'map', '🛡': 'shield-alert', '👑': 'gem', '🚬': 'flame', '🍦': 'coffee', '🖼': 'image', '🃏': 'dices', '🗂': 'folder-open',
  // Places on the scenic road: the name is enough.
  '🌾': null, '🌲': null, '🏔': null, '🏖': null, '🗼': null, '🚇': null,
};

/** Every character that can start an emoji (or the other pictures this maps), and the marks that follow it. */
const PICTURE = /(\p{Extended_Pictographic})(?:️|⃣|[\u{1F3FB}-\u{1F3FF}]|‍\p{Extended_Pictographic})*/gu;

/**
 * A piece of a line: words, a kit icon, or a key cap with a key's name on it (as ui/keyname.ts names it). A key cap
 * on a dark screen says `dark`: it is the kit's paper one there, and the hint bar's cocoa one anywhere else (see KEY_EM).
 */
export type Run = { text: string } | { icon: IconName } | { key: string; dark?: boolean };

/**
 * Cuts a line into words and icons. An emoji the kit has an icon for becomes that icon, and one it has none for in
 * words only is dropped; one it knows nothing about stays in the text, so a new emoji shows up on screen (and in
 * tests/scene-text.test.ts) rather than vanishing. `keep` leaves every emoji as typed: speech and chat are somebody's words.
 */
export function runsOf(text: string, keep = false): Run[] {
  if (keep) return [{ text }];
  const runs: Run[] = [];
  let last = 0;
  const push = (s: string) => s && runs.push({ text: s });
  for (const m of text.matchAll(PICTURE)) {
    const mapped = EMOJI_ICON[m[1]];
    if (mapped === undefined) continue;
    push(text.slice(last, m.index));
    if (mapped) runs.push({ icon: mapped });
    last = m.index! + m[0].length;
    // The space that separated the emoji from its words goes with it.
    if (text[last] === ' ') last++;
  }
  push(text.slice(last));
  return runs;
}

/** The words of a line, icons left out. */
export const plainText = (text: string, keep = false) => runsOf(text, keep).map((r) => ('text' in r ? r.text : '')).join('');

/** An icon is a little bigger than the letters beside it, and sits a third of its size away from them. */
const ICON_EM = 1.05;
const ICON_GAP = 0.3;

/**
 * A key cap is KEY_EM of the words' size high. It is the HUD's own key cap, which a canvas can't read from the
 * stylesheets: on a light label or screen the hint bar's (styles/hud.css `.hint .key`), cocoa with a white letter, a
 * darker band along its bottom and a soft shadow under it; on a dark screen the kit's (ui/kit/components.css
 * `.ui-kbd`), paper with a cocoa letter, outline and ledge. Its parts keep their proportions to the cap's height: the
 * hint bar's is 26px high round a 16px letter, with 9px corners, a 2px outline, a 3px band and 7px each side.
 */
export const KEY_EM = 1.3;
const KEY = { letter: 16 / 26, pad: 7 / 26, gap: 0.45 } as const;
const CAP = { dark: { radius: 9 / 26, line: 2 / 26, band: 3 / 26, drop: 2 / 26 }, light: { radius: 7 / 22, line: 2 / 22, ledge: 2 / 22 } } as const;

const pxOf = (font: string) => Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 16);

/** The key cap's letters: `--ui-fw-strong`, upper case, as the hint bar sets them. */
const keyFont = (cap: number) => sceneFont(600, cap * KEY.letter);

/** How wide a key cap with `name` on it is, on words `px` high: as wide as it is high, or its name and a margin. */
function keyWidth(g: CanvasRenderingContext2D, name: string, px: number): number {
  const cap = px * KEY_EM;
  const font = g.font;
  g.font = keyFont(cap);
  const w = Math.max(cap, g.measureText(name.toUpperCase()).width + 2 * cap * KEY.pad);
  g.font = font;
  return w;
}

/** Draws a key cap with `name` on it, its left edge at `x` and its middle at `mid`, for words `px` high; returns its width. */
function drawKey(g: CanvasRenderingContext2D, name: string, x: number, mid: number, px: number, dark: boolean): number {
  const cap = px * KEY_EM;
  const w = keyWidth(g, name, px);
  const top = mid - cap / 2;
  /** The cap's shape moved down `dy` and in by `inset` all round, as the next path. */
  const shape = (dy: number, inset: number, radius: number) => {
    g.beginPath();
    g.roundRect(x + inset, top + dy + inset, w - 2 * inset, cap - 2 * inset, Math.max(0, cap * radius - inset));
  };
  g.save();
  if (dark) {
    // `.ui-kbd`: a solid ledge, then the paper cap with its outline inside its edge.
    const { radius, line, ledge } = CAP.light;
    shape(cap * ledge, 0, radius);
    g.fillStyle = SCENE.cocoa;
    g.fill();
    shape(0, 0, radius);
    g.fillStyle = SCENE.paper;
    g.fill();
    shape(0, (cap * line) / 2, radius);
    g.lineWidth = cap * line;
    g.strokeStyle = SCENE.cocoa;
    g.stroke();
    g.fillStyle = SCENE.cocoa;
  } else {
    // `.hint .key`: a soft shadow, the cocoa cap and its outline, and inside the outline the band along the bottom:
    // the face in the darker color, then the face again raised by the band's height over it.
    const { radius, line, band, drop } = CAP.dark;
    shape(cap * drop, 0, radius);
    g.fillStyle = 'rgba(74, 52, 38, 0.35)';
    g.fill();
    shape(0, 0, radius);
    g.fillStyle = SCENE.cocoa;
    g.fill();
    shape(0, cap * line, radius);
    g.fillStyle = SCENE.keyBand;
    g.fill();
    g.clip();
    shape(-cap * band, cap * line, radius);
    g.fillStyle = SCENE.cocoa;
    g.fill();
    g.fillStyle = '#ffffff';
  }
  g.font = keyFont(cap);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(name.toUpperCase(), x + w / 2, mid + cap * 0.03);
  g.restore();
  return w;
}

/** How wide `runs` come out in the context's current font. */
export function measureRuns(g: CanvasRenderingContext2D, runs: Run[], px = pxOf(g.font)): number {
  let w = 0;
  runs.forEach((r, i) => {
    const last = i === runs.length - 1;
    if ('text' in r) w += g.measureText(r.text).width;
    else if ('icon' in r) w += px * ICON_EM + (last ? 0 : px * ICON_GAP);
    else w += keyWidth(g, r.key, px) + (last ? 0 : px * KEY.gap);
  });
  return w;
}

/**
 * Draws `runs` with the context's font and fill color, lined up on (x, y) as `fillText` would line up a string:
 * by `textAlign` across and `textBaseline` down. An icon takes the fill color; a key cap is the hint bar's, or the
 * kit's paper one where it says `dark` (see KEY_EM).
 */
export function fillRuns(g: CanvasRenderingContext2D, runs: Run[], x: number, y: number, maxWidth?: number): void {
  const px = pxOf(g.font);
  const color = typeof g.fillStyle === 'string' ? g.fillStyle : '#000';
  const align = g.textAlign;
  const total = measureRuns(g, runs, px);
  const squeeze = maxWidth && total > maxWidth ? maxWidth / total : 1;
  let at = align === 'center' ? -total / 2 : align === 'right' || align === 'end' ? -total : 0;
  const base = g.textBaseline;
  const iconTop = base === 'middle' ? y - (px * ICON_EM) / 2 : base === 'top' || base === 'hanging' ? y : base === 'bottom' ? y - px * ICON_EM : y - px * 0.38 - (px * ICON_EM) / 2;
  g.save();
  g.translate(x, 0);
  g.scale(squeeze, 1);
  g.textAlign = 'left';
  runs.forEach((r, i) => {
    const last = i === runs.length - 1;
    if ('text' in r) {
      g.fillText(r.text, at, y);
      at += g.measureText(r.text).width;
    } else if ('icon' in r) {
      drawIcon(g, r.icon, at, iconTop, px * ICON_EM, color, 2.1);
      at += px * ICON_EM + (last ? 0 : px * ICON_GAP);
    } else at += drawKey(g, r.key, at, iconTop + (px * ICON_EM) / 2, px, !!r.dark) + (last ? 0 : px * KEY.gap);
  });
  g.restore();
}

/** How wide `text` comes out in the context's font once its emoji are icons: `measureText` for text that `sceneText` draws. */
export const sceneWidth = (g: CanvasRenderingContext2D, text: string): number => measureRuns(g, runsOf(text));

/** `g.fillText` for a sign: the same arguments, but an emoji in the text is drawn as the kit's icon. */
export function sceneText(g: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth?: number): void {
  const runs = runsOf(text);
  if (runs.length === 1 && 'text' in runs[0]) g.fillText(runs[0].text, x, y, ...(maxWidth === undefined ? [] : [maxWidth]));
  else fillRuns(g, runs, x, y, maxWidth);
}

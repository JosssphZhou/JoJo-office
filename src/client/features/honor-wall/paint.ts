import { tr, trf } from '../../i18n';
import { HONOR_MILESTONES, HONOR_WALL, HONOR_WEEKS, type HonorWall, type HonorWeek } from '../../../shared/honor-wall';
import { fitLine, sceneFont } from '../../world/toon';
import { SCENE, sceneText } from '../../world/scene-text';
import { SCENE_WEIGHT } from '../../world/scene-type';

// The honor wall's face, painted on one canvas the size of the wall (shared/honor-wall.ts HONOR_WALL), as the
// office's signs are (dark wood, white letters): the title band across the top with the building's count, the three
// milestone plaques under it (lit or dark), and under the shelf the brass plate of each week's trophy. The shelf,
// the trophies and the plaques' frames stand out from it in 3D (world.ts).

/** Canvas pixels per meter of wall. */
export const PER_M = 500;
const WIDTH_M = HONOR_WALL.width;
const HEIGHT_M = HONOR_WALL.top - HONOR_WALL.bottom;
export const FACE_PX = { w: Math.round(WIDTH_M * PER_M), h: Math.round(HEIGHT_M * PER_M) };

/** Where things are on the wall, in meters: across from its north end (on the left as you face it), and up from the floor. */
export const PLACES = {
  /** The title band's bottom edge. */
  titleBottom: 3.05,
  /** The plaques: their middles across, and how high their middle is; how wide and tall each is. */
  plaques: [0.55, 1.7, 2.85],
  plaqueY: 2.6,
  plaque: { w: 0.95, h: 0.6 },
  /** The shelf the trophies stand on: how high its top is, and how far it runs. */
  shelfTop: 1.3,
  shelfWidth: 3.2,
  /** The trophies' and their plates' middles across, oldest week first (north), this week's last (south). */
  trophies: [0.5, 1.3, 2.1, 2.9],
  /** A trophy's plate: how wide and tall, and how high its top is (a hand's width under the shelf). */
  plate: { w: 0.7, h: 0.22, top: 1.22 },
  /** This week's red ribbon over its trophy: how high its middle is, how wide and tall it is. */
  ribbon: { y: 1.86, w: 0.38, h: 0.11 },
} as const;

/** Canvas pixels of a spot `across` m from the wall's north end and `up` m from the floor. */
const px = (m: number) => Math.round(m * PER_M);
const fromTop = (up: number) => px(HONOR_WALL.top - up);

const INK = '#ffffff';
const CREAM = '#f6e3c6';
const GOLD = '#f2c14e';
/** A plaque's slate, and its number and words lit and dark. */
const SLATE = ['#454a52', '#33373e'];
const LIT = { number: '#fff4d6', glow: 'rgba(255, 196, 64, 0.85)', words: '#f6e3c6' };
const DARK = { number: '#5b5e64', words: '#9a9ca2' };
/** A trophy's brass plate, the words engraved on it, and this week's red ribbon. */
const BRASS = ['#ecd08a', '#c99a3e'];
const ENGRAVED = '#3a281c';
const RIBBON = '#c8102e';

/** `9/14–20`, or `9/28–10/4` across two months: the days of the week that starts on Monday `week` (`2026-09-14`). */
export function weekRange(week: string): string {
  const [y, m, d] = week.split('-').map(Number);
  const start = new Date(y, m - 1, d);
  const end = new Date(y, m - 1, d + 6);
  const left = `${start.getMonth() + 1}/${start.getDate()}`;
  return end.getMonth() === start.getMonth() ? `${left}–${end.getDate()}` : `${left}–${end.getMonth() + 1}/${end.getDate()}`;
}

/** The two lines on a week's plate: who and how many, or why there's no trophy; and when. `now` is this week's. */
export function plateLines(w: HonorWeek, now: boolean): { name?: string; empty?: string; line: string } {
  const when = now ? tr('This week') : weekRange(w.week);
  if (w.top) return { name: w.top.name, line: now ? trf('Leading with {0}', w.top.count) : trf('{0} merges · {1}', w.top.count, when) };
  const empty = w.merged ? tr('Building total') : now ? tr('Up for grabs') : tr('No merges this week');
  return { empty, line: w.merged ? trf('{0} merged · {1}', w.merged, when) : when };
}

/** A plaque's line under its number: the day it was reached, or how many are still to go. */
export const plaqueLine = (goal: number, reached: string | undefined, total: number) => (reached ? trf('Reached {0}', reached) : trf('{0} to go', Math.max(0, goal - total)));

/** The weeks on the wall, oldest first as they hang from north to south, from what the office sent (this week's first). */
export function slots(wall: HonorWall | null): (HonorWeek | null)[] {
  const weeks = wall?.weeks ?? [];
  return Array.from({ length: HONOR_WEEKS }, (_, i) => weeks[HONOR_WEEKS - 1 - i] ?? null);
}

/** Paints the whole face of the wall for `wall` (null before the office has said: an empty wall). */
export function paintFace(c: HTMLCanvasElement, wall: HonorWall | null) {
  c.width = FACE_PX.w;
  c.height = FACE_PX.h;
  const g = c.getContext('2d')!;
  const W = FACE_PX.w;
  const widthAt = (weight: number) => (size: number) => (t: string) => ((g.font = sceneFont(weight, size)), g.measureText(t).width);

  // The board: the signs' dark wood, lighter toward its top, with a faint rim inside its edge.
  g.fillStyle = SCENE.sign;
  g.fillRect(0, 0, W, FACE_PX.h);
  const light = g.createLinearGradient(0, 0, 0, FACE_PX.h);
  light.addColorStop(0, 'rgba(255, 255, 255, 0.08)');
  light.addColorStop(1, 'rgba(255, 255, 255, 0)');
  g.fillStyle = light;
  g.fillRect(0, 0, W, FACE_PX.h);
  g.beginPath();
  g.roundRect(8, 8, W - 16, FACE_PX.h - 16, 14);
  g.lineWidth = 3;
  g.strokeStyle = 'rgba(255, 255, 255, 0.18)';
  g.stroke();

  // The title band: its name on the left, the building's count on the right, a gold rule under both.
  const band = fromTop(PLACES.titleBottom);
  g.fillStyle = 'rgba(0, 0, 0, 0.22)';
  g.fillRect(8, 8, W - 16, band - 8);
  g.fillStyle = GOLD;
  g.fillRect(28, band - 5, W - 56, 4);
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  g.fillStyle = INK;
  g.font = sceneFont(SCENE_WEIGHT.title, 74);
  sceneText(g, tr('Hall of Fame'), 40, band / 2 + 4);
  g.textAlign = 'right';
  g.fillStyle = CREAM;
  g.font = sceneFont(SCENE_WEIGHT.strong, 50);
  sceneText(g, trf('{0} shipped', wall?.total ?? 0), W - 40, band / 2 + 4);

  // The milestone plaques, the plaque's frame (world.ts) over its edge.
  const total = wall?.total ?? 0;
  HONOR_MILESTONES.forEach((goal, i) => {
    const reached = wall?.milestones.find((m) => m.goal === goal)?.reached;
    const w = px(PLACES.plaque.w);
    const h = px(PLACES.plaque.h);
    const x = px(PLACES.plaques[i]) - w / 2;
    const y = fromTop(PLACES.plaqueY) - h / 2;
    const slate = g.createLinearGradient(0, y, 0, y + h);
    slate.addColorStop(0, SLATE[0]);
    slate.addColorStop(1, SLATE[1]);
    g.fillStyle = slate;
    g.beginPath();
    g.roundRect(x, y, w, h, 10);
    g.fill();
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.font = sceneFont(SCENE_WEIGHT.title, 150);
    if (reached) {
      g.shadowColor = LIT.glow;
      g.shadowBlur = 28;
    }
    g.fillStyle = reached ? LIT.number : DARK.number;
    sceneText(g, String(goal), x + w / 2, y + h * 0.62);
    g.shadowBlur = 0;
    g.shadowColor = 'transparent';
    const line = fitLine(widthAt(SCENE_WEIGHT.strong), plaqueLine(goal, reached, total), w - 40, 40, 26);
    g.font = sceneFont(SCENE_WEIGHT.strong, line.size);
    g.fillStyle = reached ? LIT.words : DARK.words;
    sceneText(g, line.text, x + w / 2, y + h * 0.86);
  });

  // Over the shelf, what the trophies are for.
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = sceneFont(SCENE_WEIGHT.strong, 36);
  g.fillStyle = CREAM;
  const caption = tr('Most merges each week');
  const captionY = fromTop(1.95);
  sceneText(g, caption, W / 2, captionY);
  const half = widthAt(SCENE_WEIGHT.strong)(36)(caption) / 2 + 22;
  g.fillStyle = 'rgba(242, 193, 78, 0.55)';
  g.fillRect(W / 2 - half - 220, captionY - 1, 220, 3);
  g.fillRect(W / 2 + half, captionY - 1, 220, 3);

  // The plates under the shelf, oldest week on the left; this week's with its red ribbon.
  slots(wall).forEach((week, i) => {
    const w = px(PLACES.plate.w);
    const h = px(PLACES.plate.h);
    const x = px(PLACES.trophies[i]) - w / 2;
    const y = fromTop(PLACES.plate.top);
    const brass = g.createLinearGradient(0, y, 0, y + h);
    brass.addColorStop(0, BRASS[0]);
    brass.addColorStop(1, BRASS[1]);
    g.fillStyle = brass;
    g.beginPath();
    g.roundRect(x, y, w, h, 8);
    g.fill();
    g.lineWidth = 3;
    g.strokeStyle = 'rgba(58, 40, 28, 0.45)';
    g.stroke();
    if (!week) return;
    const now = i === HONOR_WEEKS - 1;
    const { name, empty, line } = plateLines(week, now);
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.fillStyle = ENGRAVED;
    const first = fitLine(widthAt(name ? SCENE_WEIGHT.title : SCENE_WEIGHT.body), name ?? empty ?? '', w - 36, 42, 24);
    g.font = sceneFont(name ? SCENE_WEIGHT.title : SCENE_WEIGHT.body, first.size);
    if (!name) g.fillStyle = 'rgba(58, 40, 28, 0.62)';
    sceneText(g, first.text, x + w / 2, y + h * 0.47);
    const second = fitLine(widthAt(SCENE_WEIGHT.strong), line, w - 36, 30, 20);
    g.font = sceneFont(SCENE_WEIGHT.strong, second.size);
    g.fillStyle = ENGRAVED;
    sceneText(g, second.text, x + w / 2, y + h * 0.85);
    if (now) ribbon(g, px(PLACES.trophies[i]));
  });
}

/** This week's red ribbon, over its trophy (`x` its middle): a banner with swallowtail ends and「本周」on it. */
function ribbon(g: CanvasRenderingContext2D, x: number) {
  const { y: up, w: wm, h: hm } = PLACES.ribbon;
  const w = px(wm), h = px(hm), y = fromTop(up) - h / 2, notch = h * 0.35;
  g.save();
  g.fillStyle = RIBBON;
  g.beginPath();
  g.moveTo(x - w / 2, y);
  g.lineTo(x + w / 2, y);
  g.lineTo(x + w / 2 - notch, y + h / 2);
  g.lineTo(x + w / 2, y + h);
  g.lineTo(x - w / 2, y + h);
  g.lineTo(x - w / 2 + notch, y + h / 2);
  g.closePath();
  g.fill();
  g.fillStyle = 'rgba(0, 0, 0, 0.18)';
  g.fillRect(x - w / 2 + notch, y + h - 5, w - 2 * notch, 5);
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = sceneFont(SCENE_WEIGHT.title, 34);
  sceneText(g, tr('This week'), x, y + h / 2 + 2);
  g.restore();
}

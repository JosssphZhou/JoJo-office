import { overlaps, type Box } from './layout';

export const LABELS = { near: 7, leave: 8, far: 18, farLeave: 20, askingFar: 24, focus: 10, texts: 4, total: 12 } as const;
export interface Candidate {
  id: string; distance: number; asking: boolean; waiting: number; focus: boolean; hasName?: boolean;
  /** Camera depth (m) of the employee's head. A face deeper than this sits behind the employee and cannot block its label. */
  depth?: number;
  name: Box; icon: Box; card: Box;
}
/** A fixed box; one with a camera depth is a face that only blocks employees at that depth or farther. */
export type Fixed = Box & { depth?: number };
export type Level = 'icon' | 'name' | 'card';
/** How far a label steps aside on the screen (CSS px). */
export interface Shift { dx: number; dy: number }
const GAP = 6;
const moved = (b: Box, s: Shift): Box => ({ ...b, left: b.left + s.dx, top: b.top + s.dy });
/**
 * A raised hand on the face of someone sitting farther back reads as their hand. Where it can go instead:
 * sideways off that face, away from it, no further than one face.
 */
const ASIDE = (b: Box, face: Box): Shift[] => {
  const toLeft = b.left + b.width / 2 <= face.left + face.width / 2;
  const dx = toLeft ? face.left - GAP - (b.left + b.width) : face.left + face.width + GAP - b.left;
  return Math.abs(dx) <= face.width + GAP ? [{ dx, dy: 0 }] : [];
};
const inside = (a: Box, b: Box) => a.left >= b.left && a.top >= b.top && a.left + a.width <= b.left + b.width && a.top + a.height <= b.top + b.height;
/**
 * Only choose a level. The caller's anchors stay put and lack of space never moves a label, with one exception:
 * a raised hand steps off the face of someone farther back, reported in `shifts`.
 */
export function chooseLabels(tags: Candidate[], previous: ReadonlyMap<string, Level>, fixed: Fixed[], viewport: Box, shifts?: Map<string, Shift>) {
  const out = new Map<string, Level>();
  const occupied: Fixed[] = [...fixed];
  let texts = 0;
  const priority = (a: Candidate) => a.focus ? 0 : a.asking ? 1 : 2;
  tags.sort((a, b) => priority(a) - priority(b) || (a.asking && b.asking ? a.waiting - b.waiting : 0) ||
    // Keep incumbents ahead within the same distance band; tiny camera moves cannot reshuffle a row.
    Math.floor(a.distance / 2) - Math.floor(b.distance / 2) || Number(previous.has(b.id)) - Number(previous.has(a.id)) || a.id.localeCompare(b.id));
  for (const t of tags) {
    if (out.size >= LABELS.total) break;
    if (t.distance > (t.asking ? LABELS.askingFar : previous.has(t.id) ? LABELS.farLeave : LABELS.far)) continue;
    const named = previous.get(t.id) === 'name' || previous.get(t.id) === 'card';
    const near = t.distance <= (named ? LABELS.leave : LABELS.near);
    const levels: Level[] = t.hasName === false ? ['icon'] : t.focus && t.distance <= LABELS.focus ? ['card', 'name', 'icon'] : near ? ['name', 'icon'] : ['icon'];
    for (const level of levels) {
      if (level !== 'icon' && texts >= LABELS.texts) continue;
      const b = t[level];
      if (!inside(b, viewport) || occupied.some(o => (o.depth === undefined || t.depth === undefined || o.depth <= t.depth) && overlaps(b, o, GAP))) continue;
      let at = b;
      const behind = level === 'icon' && t.asking && t.depth !== undefined ? occupied.find(o => o.depth !== undefined && o.depth > t.depth! && overlaps(b, o, GAP)) : undefined;
      const step = behind && ASIDE(b, behind).find(s => { const m = moved(b, s); return inside(m, viewport) && !occupied.some(o => overlaps(m, o, GAP)); });
      if (step) { at = moved(b, step); shifts?.set(t.id, step); }
      occupied.push(at); out.set(t.id, level);
      if (level !== 'icon') texts++;
      break;
    }
  }
  return out;
}

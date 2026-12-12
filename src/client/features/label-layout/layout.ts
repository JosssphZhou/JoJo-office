/** CSS-pixel rectangles on the screen. Pure maths: nothing here imports three.js or the DOM. */
export interface Box { left: number; top: number; width: number; height: number }

export const overlaps = (a: Box, b: Box, gap = 4): boolean =>
  a.left < b.left + b.width + gap && a.left + a.width + gap > b.left &&
  a.top < b.top + b.height + gap && a.top + a.height + gap > b.top;

export const union = (a: Box, b: Box): Box => {
  const left = Math.min(a.left, b.left);
  const top = Math.min(a.top, b.top);
  return { left, top, width: Math.max(a.left + a.width, b.left + b.width) - left, height: Math.max(a.top + a.height, b.top + b.height) - top };
};

export const contains = (box: Box, x: number, y: number, pad = 0): boolean =>
  x >= box.left - pad && x <= box.left + box.width + pad && y >= box.top - pad && y <= box.top + box.height + pad;

/** Try nearby rows before hiding a name; never stack it on a more important label. */
export function placeName(anchor: Box, occupied: readonly Box[], viewport: Box): Box | undefined {
  if (anchor.width > viewport.width || anchor.height > viewport.height) return;
  for (const dy of [0, -30, 30, -60, 60, -90, 90]) {
    for (const dx of [0, -24, 24]) {
      const box = { ...anchor,
        left: Math.max(viewport.left, Math.min(viewport.left + viewport.width - anchor.width, anchor.left + dx)),
        top: Math.max(viewport.top, Math.min(viewport.top + viewport.height - anchor.height, anchor.top + dy)),
      };
      if (!occupied.some(other => overlaps(box, other))) return box;
    }
  }
}

/** Clamp a card into view and try the nearest free edges of HUD panels before dropping it. */
export function placeCard(anchor: Box, fixed: readonly Box[], viewport: Box): Box | undefined {
  if (anchor.width > viewport.width || anchor.height > viewport.height) return;
  const clampX = (x: number) => Math.max(viewport.left, Math.min(viewport.left + viewport.width - anchor.width, x));
  const clampY = (y: number) => Math.max(viewport.top, Math.min(viewport.top + viewport.height - anchor.height, y));
  const xs = [clampX(anchor.left), ...fixed.flatMap(b => [clampX(b.left - anchor.width - 6), clampX(b.left + b.width + 6)])];
  const ys = [clampY(anchor.top), ...fixed.flatMap(b => [clampY(b.top - anchor.height - 6), clampY(b.top + b.height + 6)])];
  const candidates = xs.flatMap(left => ys.map(top => ({ ...anchor, left, top })))
    .sort((a, b) => Math.hypot(a.left-anchor.left,a.top-anchor.top)-Math.hypot(b.left-anchor.left,b.top-anchor.top));
  return candidates.find(b => !fixed.some(o => overlaps(b,o,2)));
}

/** A worker's label as the camera sees it this frame. */
export interface Tag {
  id: string;
  /** Distance from the camera (m), and from the player (m). */
  depth: number;
  away: number;
  /** Selected (its staff card is open) or under the pointer: its card is always open, and first in line. */
  pinned: 'selected' | 'hovered' | undefined;
  /** Asking you something: it goes ahead of the others. */
  asking: boolean;
  /** Where its short name sits, and where its task card would sit, before any moving about. */
  name?: Box;
  card?: Box;
}

/** How near the player (m) a card opens, and how far it stays open once it has; the most that open for being near. */
export const CARD = { near: 4, leave: 5, most: 3 };

/** Whose task card opens: the pinned ones, and the few nearest, with a wider margin to close than to open. */
export function openCards(tags: readonly Tag[], open: ReadonlySet<string>): Set<string> {
  const out = new Set(tags.filter(t => t.pinned).map(t => t.id));
  tags
    .filter(t => !t.pinned && t.away < (open.has(t.id) ? CARD.leave : CARD.near))
    .sort((a, b) => a.away - b.away)
    .slice(0, CARD.most)
    .forEach(t => out.add(t.id));
  return out;
}

export interface Placed { card: boolean; cardBox?: Box; name?: Box }

/**
 * Who gets room on the screen. `fixed` are boxes that can't move (the red pins). Selected and hovered
 * cards go first; all cards move into view and off fixed panels, and show as long as they cover nothing
 * already placed; then every name that has no card, nearer and asking ones first, shifted to free
 * space or left out when there is none.
 */
export function arrange(tags: readonly Tag[], open: ReadonlySet<string>, fixed: readonly Box[], viewport: Box): Map<string, Placed> {
  const rank = (t: Tag) => (t.pinned === 'selected' ? 0 : t.pinned ? 1 : t.asking ? 2 : 3) * 1e4 + t.depth;
  const order = [...tags].sort((a, b) => rank(a) - rank(b));
  const occupied = [...fixed];
  const out = new Map<string, Placed>();
  for (const pass of ['pinned', 'open'] as const) {
    for (const t of order) {
      if (out.has(t.id) || !t.card || !open.has(t.id)) continue;
      const forced = !!t.pinned;
      if ((pass === 'pinned') !== forced) continue;
      const cardBox = placeCard(t.card, fixed, viewport);
      if (!cardBox || occupied.slice(fixed.length).some(o => overlaps(cardBox, o, 2))) continue;
      occupied.push(cardBox);
      out.set(t.id, { card: true, cardBox });
    }
  }
  for (const t of order) {
    if (out.has(t.id)) continue;
    const name = t.name && placeName(t.name, occupied, viewport);
    if (name) occupied.push(name);
    out.set(t.id, { card: false, name });
  }
  return out;
}

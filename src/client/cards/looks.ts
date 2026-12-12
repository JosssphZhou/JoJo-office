// How a card is colored. The three the reference cards have (docs/升级卡片.md): violet with the silver rainbow
// frame, amber and lilac with plain ones; and three more of our own for the cards after those. Which one a card
// gets comes from its id, so an agent keeps its colors whatever else is in the file. A card at the top tier, the
// rarest, has a look of its own instead, the same whatever its id: rainbow foil over the whole card.
import type { LevelCard } from '../../shared/level-cards';
import type { Carving } from './pixel-type';

export interface Look {
  /** The silver rainbow frame, which a card at HOLO or above has whatever its look. */
  foil: boolean;
  /** Foil over the panel too, not only the frame: the top tier's. */
  prism?: boolean;
  /** The frame, and the line on its inner edge. */
  rim: string;
  rimLine: string;
  /** The panel: its ground, and the two glows on it (top right and bottom left). */
  ground: string;
  glowA: string;
  glowB: string;
  /** Corner marks; the notice line's dot, words, and number. */
  corner: string;
  dot: string;
  net: string;
  notice: string;
  number: string;
  /** LEVEL UP, and the shadow its letters cast. */
  title: string;
  titleShade: string;
  titleFringe: string;
  /** The levels line: LV, the old level, the arrow, the new level's box and number. */
  lv: string;
  from: string;
  arrow: string;
  box: string;
  to: string;
  /** Who it is: name, subtitle, the four keys and their values, TIER's mark and count. */
  name: string;
  sub: string;
  key: string;
  value: string;
  mark: string;
  count: string;
  /** The avatar: its edge, the glow behind the figure, the dark at its corners, its stars, its level tab. */
  frame: string;
  aura: string;
  deep: string;
  star: string;
  tab: string;
  tabInk: string;
  /** The stats: labels, lit and unlit segments, the hatching when there is no data, the numbers. */
  stat: string;
  lit: string;
  unlit: string;
  hatch: string;
  none: string;
  figure: string;
  dash: string;
  /** Experience: EXP, the numbers, the bar's edge, stripes and empty part. */
  exp: string;
  expNow: string;
  expOf: string;
  expEdge: string;
  expFill: string;
  expEmpty: string;
  /** The last line: its words, and the tier and NIGHT SHIFT in it. */
  foot: string;
  footBold: string;
  /** The glow round the card on the page, and the edge of the card when it turns. */
  halo: string;
}

const VIOLET: Look = {
  foil: true,
  rim: '#dcd5ea',
  rimLine: '#9d8fc4',
  ground: '#110a1f',
  glowA: '#43218a',
  glowB: '#3c1a8c',
  corner: '#9a7cf0',
  dot: '#f4b25e',
  net: '#e7e1f0',
  notice: '#8f6cf0',
  number: '#9a93ab',
  title: '#f6f2fc',
  titleShade: '#3b1d58',
  titleFringe: '#8a5cff',
  lv: '#a184e8',
  from: '#9b93b6',
  arrow: '#f4b25e',
  box: '#8a6cf0',
  to: '#f6f2fc',
  name: '#f7f2fb',
  sub: '#bba6ec',
  key: '#857d97',
  value: '#e6e0ef',
  mark: '#a684f0',
  count: '#8b8399',
  frame: '#a58ad2',
  aura: '#8d5cf2',
  deep: '#1e0f3e',
  star: '#f1eaff',
  tab: '#c48af8',
  tabInk: '#4e2690',
  stat: '#ddd6e6',
  lit: '#8344f5',
  unlit: '#1a122c',
  hatch: '#30254a',
  none: '#cfc6dc',
  figure: '#f6f1f8',
  dash: '#7d7690',
  exp: '#a383f0',
  expNow: '#eee8f4',
  expOf: '#a89cb9',
  expEdge: '#5b3ba4',
  expFill: '#bb86fc',
  expEmpty: '#10071f',
  foot: '#a59bb2',
  footBold: '#efe9f4',
  halo: '#7c4dff',
};

const AMBER: Look = {
  foil: false,
  rim: '#5b4842',
  rimLine: '#33262a',
  ground: '#1e151b',
  glowA: '#43263a',
  glowB: '#3a1d2c',
  corner: '#7d6a64',
  dot: '#f0a24a',
  net: '#e6c7aa',
  notice: '#a97b97',
  number: '#937d76',
  title: '#f8bd92',
  titleShade: '#5a2620',
  titleFringe: '#f4c3a0',
  lv: '#a77a88',
  from: '#9d7c73',
  arrow: '#f0a24a',
  box: '#a8708c',
  to: '#f8caa2',
  name: '#f8c9a0',
  sub: '#c99481',
  key: '#7d6662',
  value: '#d8b39a',
  mark: '#b0827c',
  count: '#8e7a74',
  frame: '#7d676c',
  aura: '#5d3a7a',
  deep: '#24142e',
  star: '#f3dccd',
  tab: '#8e6457',
  tabInk: '#2b1915',
  stat: '#cba48f',
  lit: '#a03c98',
  unlit: '#281c25',
  hatch: '#3a2a35',
  none: '#cdb0a0',
  figure: '#e2bb9e',
  dash: '#7d6862',
  exp: '#a0687a',
  expNow: '#ead1bd',
  expOf: '#a48b80',
  expEdge: '#6b3a55',
  expFill: '#c96d95',
  expEmpty: '#150d12',
  foot: '#9a847c',
  footBold: '#e8cdb8',
  halo: '#c4643f',
};

const LILAC: Look = {
  foil: false,
  rim: '#6f6e7d',
  rimLine: '#3d3c48',
  ground: '#2b2a38',
  glowA: '#45416a',
  glowB: '#3a3658',
  corner: '#8d8c99',
  dot: '#e0a46a',
  net: '#c3c2cd',
  notice: '#9188bc',
  number: '#9c9ba8',
  title: '#cdc6e4',
  titleShade: '#3a3552',
  titleFringe: '#ddd8ee',
  lv: '#8d87ab',
  from: '#908ea4',
  arrow: '#e0a46a',
  box: '#7c71b4',
  to: '#d7d2e7',
  name: '#d3cee3',
  sub: '#9a93b6',
  key: '#767586',
  value: '#c8c5d4',
  mark: '#a3a1b8',
  count: '#8a8997',
  frame: '#5d5b6b',
  aura: '#8f86d8',
  deep: '#3a3460',
  star: '#eeebff',
  tab: '#7c719e',
  tabInk: '#24203a',
  stat: '#cdc9d8',
  lit: '#6b47cc',
  unlit: '#33323f',
  hatch: '#423f56',
  none: '#c4c0d0',
  figure: '#dad4e4',
  dash: '#7b7a8a',
  exp: '#8174ae',
  expNow: '#dcd8e6',
  expOf: '#9997a8',
  expEdge: '#4d4870',
  expFill: '#7563b4',
  expEmpty: '#1c1b26',
  foot: '#9493a2',
  footBold: '#d9d6e2',
  halo: '#8f86d8',
};

/** Ours: the same make as the three above, in green, rose and blue. */
const JADE: Look = {
  ...AMBER,
  rim: '#3f5650',
  rimLine: '#22302d',
  ground: '#0f1a18',
  glowA: '#1d3b33',
  glowB: '#173029',
  corner: '#5f7d74',
  dot: '#f0c45a',
  net: '#cfe6dc',
  notice: '#5fbf98',
  number: '#7f978f',
  title: '#9fe8c4',
  titleShade: '#123d2e',
  titleFringe: '#c8f4de',
  lv: '#62b892',
  from: '#7f9a90',
  arrow: '#f0c45a',
  box: '#3fae84',
  to: '#d6f6e6',
  name: '#d2f3e2',
  sub: '#71c7a1',
  key: '#677c75',
  value: '#bfdccf',
  mark: '#5fd0a0',
  count: '#76908a',
  frame: '#4d6a62',
  aura: '#2f9f78',
  deep: '#0f2a22',
  star: '#e6fff4',
  tab: '#3f8f72',
  tabInk: '#0d2219',
  stat: '#bcd9cc',
  lit: '#2fbf88',
  unlit: '#1b2c27',
  hatch: '#26392f',
  none: '#b6d2c6',
  figure: '#d7efe4',
  dash: '#69817a',
  exp: '#4fb48c',
  expNow: '#dcefe6',
  expOf: '#8aa39a',
  expEdge: '#2a6b55',
  expFill: '#3fc290',
  expEmpty: '#0a1411',
  foot: '#86a097',
  footBold: '#d6ece2',
  halo: '#3fc28f',
};

const ROSE: Look = {
  ...AMBER,
  rim: '#5e4450',
  rimLine: '#36242c',
  ground: '#1d1117',
  glowA: '#47203a',
  glowB: '#3a1830',
  corner: '#866874',
  dot: '#f2b45a',
  net: '#f0d2dc',
  notice: '#e0709c',
  number: '#9a8189',
  title: '#ffb3c8',
  titleShade: '#5a1a33',
  titleFringe: '#ffd3e0',
  lv: '#d77fa0',
  from: '#a58390',
  arrow: '#f2b45a',
  box: '#d0628e',
  to: '#ffdbe6',
  name: '#ffd5e1',
  sub: '#e891b0',
  key: '#82676f',
  value: '#e6c3cf',
  mark: '#f07aa4',
  count: '#977d86',
  frame: '#7a5d68',
  aura: '#c2457a',
  deep: '#2e1020',
  star: '#ffeef4',
  tab: '#a8577a',
  tabInk: '#2a0f1b',
  stat: '#e1bfcb',
  lit: '#e0487f',
  unlit: '#2e1c24',
  hatch: '#3d2731',
  none: '#dcbcc7',
  figure: '#f6dbe4',
  dash: '#86707a',
  exp: '#d4688f',
  expNow: '#f6dde6',
  expOf: '#a98d97',
  expEdge: '#7a2e4c',
  expFill: '#e05a8a',
  expEmpty: '#160b10',
  foot: '#a58e97',
  footBold: '#f2d8e1',
  halo: '#f06292',
};

const AZURE: Look = {
  ...AMBER,
  rim: '#43546a',
  rimLine: '#232d3b',
  ground: '#0e1522',
  glowA: '#1b3354',
  glowB: '#172a47',
  corner: '#62778f',
  dot: '#f2b45a',
  net: '#d3e2f2',
  notice: '#5f9fe6',
  number: '#8193a8',
  title: '#a9d4ff',
  titleShade: '#142b4f',
  titleFringe: '#d3e9ff',
  lv: '#6fa3dc',
  from: '#8495aa',
  arrow: '#f2b45a',
  box: '#4f8ed8',
  to: '#dcecff',
  name: '#d7e8fb',
  sub: '#7fb0e6',
  key: '#69798c',
  value: '#c4d5e8',
  mark: '#6fb0f2',
  count: '#7d8ea2',
  frame: '#516780',
  aura: '#3a78c8',
  deep: '#0f2240',
  star: '#eef6ff',
  tab: '#4a76a6',
  tabInk: '#0c1a2c',
  stat: '#c1d2e4',
  lit: '#3f8ef0',
  unlit: '#1b2638',
  hatch: '#26334a',
  none: '#bccbdc',
  figure: '#dae6f3',
  dash: '#6f7f92',
  exp: '#5f9ae0',
  expNow: '#dde9f6',
  expOf: '#8c9cb0',
  expEdge: '#2c5288',
  expFill: '#4d93ec',
  expEmpty: '#0a0f18',
  foot: '#8796a8',
  footBold: '#d7e3f0',
  halo: '#5aa9f0',
};

/** The top tier's: deep violet lit from both sides by the two ends of a rainbow, magenta and teal, with gold for the
 * marks a hand would go to first, and foil over all of it. */
const PRISM: Look = {
  ...VIOLET,
  prism: true,
  rim: '#e6e1f1',
  rimLine: '#a796d4',
  ground: '#0e0919',
  glowA: '#6a2a9c',
  glowB: '#1d5a8c',
  corner: '#f1c76a',
  dot: '#f1c76a',
  notice: '#f1c76a',
  titleFringe: '#ff5fb4',
  lv: '#f1c76a',
  arrow: '#f1c76a',
  box: '#f1c76a',
  sub: '#d9c6ff',
  mark: '#f1c76a',
  frame: '#e3c27a',
  aura: '#a35cf2',
  deep: '#170c33',
  tab: '#f1c76a',
  tabInk: '#3a2208',
  lit: '#b45cf5',
  exp: '#f1c76a',
  expEdge: '#b08a3e',
  expFill: '#f5d27e',
  halo: '#c18cff',
};

/** In the order an id's hash picks from; the order is what puts the reference's three on the boss's first three cards. */
const LOOKS: readonly Look[] = [JADE, AMBER, ROSE, AZURE, LILAC, VIOLET];

/** FNV-1a, 32 bits: the same number for the same id everywhere. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (const b of new TextEncoder().encode(s)) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  return h;
}

/** Whether the card is at the top tier, the last there is. */
export const topTier = (card: LevelCard): boolean => card.tier.of > 0 && card.tier.index >= card.tier.of;

/** The card's look; from HOLO up it has the silver rainbow frame whatever the look, and at the top tier the
 * top tier's own. */
export function lookOf(card: LevelCard): Look {
  if (topTier(card)) return PRISM;
  const look = LOOKS[hash(card.id) % LOOKS.length];
  return card.tier.index >= 3 && !look.foil ? { ...look, foil: true, rim: '#d9d6e2', rimLine: look.rimLine } : look;
}

/** How the card's letters are cut (pixel-type.ts, holo.ts), by how rare it is: the top tier's deepest, with the
 * laser's rainbow running in the cuts; the tiers between with metal edges and a little of the rainbow; the lowest
 * a shallow matte cut that never shines. */
export function carvingOf(card: LevelCard): Carving {
  if (topTier(card)) return { depth: 1, metal: 1, laser: 1 };
  if (card.tier.index > 1) return { depth: 0.85, metal: 0.8, laser: 0.35 };
  return { depth: 0.6, metal: 0, laser: 0 };
}

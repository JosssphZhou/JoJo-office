// The level-up cards: one trading card per agent the boss's team runs, with its level, tier and five stats.
// Another program works the numbers out of the agents' records and writes them to a JSON file; the office
// only reads it (server/level-cards.ts) and the page at /cards draws it (client/cards/). Only the boss sees it.

/** The page, and where it reads the cards from. Not under /api/, which the herdr observer shuts (herdr/policy.ts). */
export const LEVEL_CARDS_PAGE = '/cards';
export const LEVEL_CARDS_DATA = '/cards/data';
/** Where a card's portrait is read from: this, then the file's name (server/level-cards.ts). */
export const LEVEL_CARD_PHOTOS = '/cards/photos/';
/** A portrait's file name: a PNG in the photos folder, nothing that could reach outside it. */
export const PORTRAIT_FILE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}\.png$/;
/** How many of a portrait's pixels go across the window when its card says nothing else (client/cards/portrait.ts),
 * and how few and how many a card may say. */
export const PORTRAIT_WIDTH = 32;
const PORTRAIT_WIDTHS = [16, 96] as const;

/** The pictures a card can have, each a figure of the office's own drawn in pixels (client/cards/avatars/). */
export const LEVEL_CARD_AVATARS = ['manager', 'reviewer', 'patrol', 'copy', 'dev-claude', 'dev-codex'] as const;
export type LevelCardAvatar = (typeof LEVEL_CARD_AVATARS)[number];

/** The five stats, in the card's order. */
export const LEVEL_CARD_STATS = ['output', 'ping', 'uptime', 'memory', 'signal'] as const;
export type LevelCardStatKey = (typeof LEVEL_CARD_STATS)[number];

/** One stat: how full its bar is (0 to 1), or null for no data yet, and the short text right of it. */
export interface LevelCardStat {
  bar: number | null;
  text: string;
}

/** The notice line's left part, when a card has its own: a pixel icon, rows from the top with # for a square, and
 * words after it. */
export interface LevelCardNotice {
  icon: string[];
  text: string;
}

/** A card's own words for the Chinese page, each '' where it has none and the English shows instead. */
export interface LevelCardChinese {
  subtitle: string;
  tier: string;
  nextTier: string;
}

/** One card. Its words are drawn in pixel fonts (client/cards/pixel-type.ts), which have printable ASCII and, for
 * the Chinese page, the common Chinese characters: a letter outside them shows as a block. Everything but `zh`
 * keeps to printable ASCII, so the English page has a letter for every one. */
export interface LevelCard {
  id: string;
  no: number;
  of: number;
  name: string;
  /** Under the name: what it does, such as Engineering manager. */
  subtitle: string;
  avatar: LevelCardAvatar;
  levelFrom: number;
  level: number;
  /** '' when it has none yet, which the card shows as No class yet. */
  spec: string;
  /** When set, the row that shows the spec shows TEAM and this instead. */
  team: string;
  crew: string;
  tier: { name: string; index: number; of: number };
  stats: Record<LevelCardStatKey, LevelCardStat>;
  toNext: number;
  exp: { current: number; next: number };
  nightShift: boolean;
  /** Null at the top tier, where the card leaves the NEXT TIER line out. */
  nextTier: { name: string; atLevel: number } | null;
  /** A pixel portrait to stand in the window instead of the figure (client/cards/portrait.ts): a file name in the
   * photos folder, or ''. */
  portrait: string;
  /** How many of the portrait's pixels go across the window: PORTRAIT_WIDTH unless the card says otherwise. */
  portraitWidth: number;
  /** Its own notice line instead of ours, or null. */
  notice: LevelCardNotice | null;
  zh: LevelCardChinese;
}

export interface LevelCards {
  generatedAt: number | null;
  cards: LevelCard[];
}

/** The experience reaching `level` takes, all told: the curve the file's numbers are worked out on. */
export const levelExp = (level: number) => 50 * level * level;

export const NO_LEVEL_CARDS: LevelCards = { generatedAt: null, cards: [] };

/** At most this many cards, and this long a text, whatever the file says. */
const MAX_CARDS = 64;
const text = (v: unknown, max = 40) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const int = (v: unknown, min = 0, max = 1e9) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : min);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** At most this many squares each way in a notice's icon. */
const ICON_SQUARES = 16;

function notice(raw: unknown): LevelCardNotice | null {
  const n = obj(raw);
  const icon = Array.isArray(n.icon) ? n.icon.slice(0, ICON_SQUARES).map((row) => (typeof row === 'string' && /^[#.]+$/.test(row) ? row.slice(0, ICON_SQUARES) : '')) : [];
  const text = typeof n.text === 'string' ? n.text.trim().slice(0, 24) : '';
  return icon.some(Boolean) || text ? { icon, text } : null;
}

function stat(raw: unknown): LevelCardStat {
  const s = obj(raw);
  const bar = typeof s.bar === 'number' && Number.isFinite(s.bar) ? Math.min(1, Math.max(0, s.bar)) : null;
  return { bar, text: text(s.text, 16) };
}

function card(raw: unknown): LevelCard | null {
  const c = obj(raw);
  const name = text(c.name, 24);
  if (!name) return null;
  const level = int(c.level, 1, 999);
  const tier = obj(c.tier);
  const exp = obj(c.exp);
  const next = obj(c.nextTier);
  const stats = obj(c.stats);
  const zh = obj(c.zh);
  const avatar = LEVEL_CARD_AVATARS.find((a) => a === c.avatar) ?? 'manager';
  const portrait = typeof c.portrait === 'string' && PORTRAIT_FILE.test(c.portrait) ? c.portrait : '';
  const across = c.portraitWidth;
  const portraitWidth = typeof across === 'number' && Number.isInteger(across) && across >= PORTRAIT_WIDTHS[0] && across <= PORTRAIT_WIDTHS[1] ? across : PORTRAIT_WIDTH;
  return {
    id: text(c.id, 64) || name,
    no: int(c.no, 0, 999),
    of: int(c.of, 0, 999),
    name,
    subtitle: text(c.subtitle),
    avatar,
    levelFrom: int(c.levelFrom ?? level - 1, 1, 999),
    level,
    spec: text(c.spec, 24),
    team: text(c.team, 24),
    crew: text(c.crew, 24),
    tier: { name: text(tier.name, 16), index: int(tier.index, 0, 99), of: int(tier.of, 0, 99) },
    stats: Object.fromEntries(LEVEL_CARD_STATS.map((k) => [k, stat(stats[k])])) as LevelCard['stats'],
    toNext: int(c.toNext),
    exp: { current: int(exp.current), next: int(exp.next) },
    nightShift: c.nightShift === true,
    nextTier: text(next.name, 16) ? { name: text(next.name, 16), atLevel: int(next.atLevel, 1, 999) } : null,
    portrait,
    portraitWidth,
    notice: notice(c.notice),
    zh: { subtitle: text(zh.subtitle, 24), tier: text(zh.tier, 12), nextTier: text(zh.nextTier, 12) },
  };
}

/** The cards in a file's JSON, each field checked and cut to size; anything that isn't a card is left out. */
export function parseLevelCards(raw: unknown): LevelCards {
  const r = obj(raw);
  const cards = Array.isArray(r.cards) ? r.cards.slice(0, MAX_CARDS).map(card).filter((c): c is LevelCard => !!c) : [];
  return { generatedAt: typeof r.generatedAt === 'number' && Number.isFinite(r.generatedAt) ? r.generatedAt : null, cards };
}

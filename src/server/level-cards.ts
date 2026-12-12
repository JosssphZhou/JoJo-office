// The level-up cards (shared/level-cards.ts): where their file is, reading it, and who may see them, which is
// the boss alone. The file is written by another program, whole each time, so it is read afresh on every request.
// The figure in the cards' windows (shared/card-figures.ts) has a file of its own beside it, read the same way, and
// a card's portrait (shared/level-cards.ts) is a picture in a folder beside them.
import { readFile, stat } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import path from 'node:path';
import type { Session } from './auth.js';
import type { Ctx } from './office/context.js';
import { isHerdr, localObserver } from './herdr/mode.js';
import { visitorToken } from './visitor-rules/http.js';
import { visitorOf } from './visitor-rules/policy.js';
import { NO_LEVEL_CARDS, parseLevelCards, PORTRAIT_FILE, type LevelCards } from '../shared/level-cards.js';
import { NO_CARD_FIGURES, parseCardFigures, type CardFigures } from '../shared/card-figures.js';

/** The file's name in the office's home, and the variable that points somewhere else. */
export const LEVEL_CARDS_FILE = '升级卡片.json';
export const LEVEL_CARDS_ENV = 'AGENT_OFFICE_LEVEL_CARDS';
const MAX_BYTES = 512 * 1024;

export function levelCardsFile(ctx: Ctx, env: NodeJS.ProcessEnv = process.env): string {
  return env[LEVEL_CARDS_ENV] || path.join(ctx.cfg.dir, LEVEL_CARDS_FILE);
}

/** The figure file's name beside the cards' file, and the variable that points somewhere else. */
export const CARD_FIGURES_FILE = '升级卡片头像.json';
export const CARD_FIGURES_ENV = 'AGENT_OFFICE_CARD_FIGURES';

export function cardFiguresFile(ctx: Ctx, env: NodeJS.ProcessEnv = process.env): string {
  return env[CARD_FIGURES_ENV] || path.join(ctx.cfg.dir, CARD_FIGURES_FILE);
}

/** The portraits' folder beside the cards' file, and the variable that points somewhere else. */
export const CARD_PHOTOS_DIR = '升级卡片照片';
export const CARD_PHOTOS_ENV = 'AGENT_OFFICE_CARD_PHOTOS';
/** A portrait is pixel art a few dozen pixels a side: a file far bigger than that is not one. */
const MAX_PHOTO_BYTES = 1024 * 1024;

export function cardPhotosDir(ctx: Ctx, env: NodeJS.ProcessEnv = process.env): string {
  return env[CARD_PHOTOS_ENV] || path.join(ctx.cfg.dir, CARD_PHOTOS_DIR);
}

/** The portrait called `name` in `dir`, or null when `name` is not a portrait's or the file is missing or too big,
 * never an error. */
export async function readCardPhoto(dir: string, name: string): Promise<Buffer | null> {
  if (!PORTRAIT_FILE.test(name) || path.basename(name) !== name) return null;
  try {
    const file = path.join(dir, name);
    const info = await stat(file);
    if (!info.isFile() || info.size > MAX_PHOTO_BYTES) return null;
    return await readFile(file);
  } catch {
    return null;
  }
}

/** `parse` of the JSON in `file`, or `none` when it is missing, too big or not JSON, never an error. */
async function readJson<T>(file: string, parse: (raw: unknown) => T, none: T): Promise<T> {
  try {
    const info = await stat(file);
    if (!info.isFile() || info.size > MAX_BYTES) return none;
    return parse(JSON.parse(await readFile(file, 'utf8')));
  } catch {
    return none;
  }
}

/** The cards in `file`: none when it is missing, too big or not JSON, never an error. */
export const readLevelCards = (file: string): Promise<LevelCards> => readJson(file, parseLevelCards, NO_LEVEL_CARDS);

/** The figure in `file`: none when it is missing, too big or not JSON, never an error. */
export const readCardFigures = (file: string): Promise<CardFigures> => readJson(file, parseCardFigures, NO_CARD_FIGURES);

/**
 * Whether a request is the boss's. In the herdr office that is the page on this computer (herdr/mode.ts), the
 * only one the office answers at all (herdr/policy.ts). Elsewhere it is a signed-in owner: the shared password or
 * a sign-in link, an admin's account, the account the office crowns, or the desktop client. Never a browser that
 * is a visitor's, on the LAN entrance or in the office, whatever it is signed in as.
 */
export function levelCardsOwner(ctx: Ctx, req: IncomingMessage, session: Session): boolean {
  const token = visitorToken(req);
  if (token && [...ctx.clients.values()].some((c) => c.visitorToken === token && (c.lanVisitor || visitorOf(c)))) return false;
  if (isHerdr(ctx.cfg)) return localObserver(req, ctx.cfg);
  const account = session.account;
  return !!session.desktopName || ctx.meOf(account?.id).admin || (!!account && !!ctx.features.king && account.name === ctx.features.king);
}

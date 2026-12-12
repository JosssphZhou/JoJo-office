// The lobby's honor wall (shared/honor-wall.ts): nothing to send it, it only shows. Whoever arrives in the lobby
// gets what it shows; after that the herdr source tells the lobby when it changes (herdr/honor-wall.ts).
import { honorWallHangs } from '../../../shared/honor-wall.js';
import { honorWallOf } from '../../herdr/honor-wall.js';
import type { ViewPieces } from './types.js';

/** What the wall shows, for someone arriving in the lobby of the herdr office; nothing anywhere else. */
export const honorView: ViewPieces['honor'] = (ctx, floor) => (honorWallHangs(floor?.id) ? honorWallOf(ctx)?.view() : undefined);

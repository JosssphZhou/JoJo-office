import { waitingFirstSource } from '../../waiting-first/index.js';
import type { ViewPieces } from './types.js';

/** Who to answer first on the floor someone arrives on, when the office asks (see server/waiting-first/). */
export const waitingFirstView: ViewPieces['waitingFirst'] = (ctx, floor) => (floor && waitingFirstSource(ctx)?.first(floor.id)) || null;

// Kenney Furniture Kit, CC0: the dice table's round table and chairs. See models/kenney-furniture/SOURCES.md.
import tableRoundUrl from '../../models/kenney-furniture/tableRound.glb?url';
import chairUrl from '../../models/kenney-furniture/chair.glb?url';

export const DICE_MODELS = {
  'dice-table': { url: tableRoundUrl, preload: true },
  'dice-chair': { url: chairUrl, preload: true },
} as const;

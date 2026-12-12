// CreativeTrio's trophy from Poly Pizza, CC0: one on the honor wall's shelf for each week's top employee. See models/honor-wall/SOURCES.md.
import trophyUrl from '../../models/honor-wall/honor-trophy.glb?url';

export const HONOR_MODELS = {
  'honor-trophy': { url: trophyUrl, preload: true },
} as const;

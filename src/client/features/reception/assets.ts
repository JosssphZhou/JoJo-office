// Kenney Furniture Kit, CC0. See models/kenney-furniture/SOURCES.md.
import deskUrl from '../../models/kenney-furniture/desk.glb?url';

/** The reception desk's model, loaded before the office is built (the fixture takes it with model()). */
export const RECEPTION_MODELS = {
  'reception-desk': { url: deskUrl, preload: true },
} as const;

import type { DogBreed } from './dog.js';

/** Encloses the exported model in every ground pose, including the long coat and tail. */
export const DOG_RADII: Record<DogBreed, number> = {
  golden: .82, corgi_long: .60, mameshiba: .41,
  pup: .55, corgi: .55, dachshund: .65, pug: .50, shiba: .55, pomeranian: .50,
};
export const PACK_STEP_MS = 50;

import { NO_FEATURES } from '../src/shared/features.js';
import type { SceneSnapshot } from '../src/shared/federation/protocol.js';
export const roomScene = (): SceneSnapshot => ({
  map: { pick: 'office', custom: [] },
  appearance: { ...NO_FEATURES, dogPack: true, bossOffice: true },
  floors: ['herdr-all', 'real-project'].map((id, i) => ({
    info: {
      id,
      name: i ? 'Original project' : 'Original lobby',
      dir: '',
      palette: i,
      addedBy: '',
      addedAt: 0,
      workers: 0,
      busy: 0,
      waiting: 0,
      people: 0,
      wing: i,
    },
    view: {
      floor: id,
      plan: {
        wing: i,
        labels: {},
        ...(i ? { table: { sides: 4, head: true } } : { table: { sides: 0, head: false, wardrobe: true } }),
      },
      decor: [],
      dog: null,
      cat: null,
      ball: {},
      cars: [],
      jukebox: { on: false, track: 'rainy-window', startedAt: 0, elapsed: 0 },
    },
  })),
});

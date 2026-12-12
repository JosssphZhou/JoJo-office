import type { PhotoInfo } from '../../../shared/photo-booth';
import type { Slice } from '../store';

declare module '../store' {
  interface Store {
    /** The photos on the wall beside the lobby's photo booth, newest first (empty off the lobby). */
    photos: PhotoInfo[];
  }
  interface Topics {
    photos: true;
  }
}

export const photoBooth: Slice = {
  init(s) {
    s.photos = [];
  },
  on: {
    'photo.wall'(s, m) {
      s.photos = m.photos;
      return ['photos'];
    },
  },
  enter(s, v) {
    s.photos = v.photos ?? [];
    return ['photos'];
  },
};

import golden from '../../models/dog-golden.glb?url';
import mameshiba from '../../models/dog-mameshiba.glb?url';

// URLs alone do not download models. Only an enabled companion's first sync does.
export const DOG_PACK_MODELS = {
  'dog-golden': { url: golden, preload: false },
  'dog-mameshiba': { url: mameshiba, preload: false },
};

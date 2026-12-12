import throne from '../../models/castle-throne.glb?url';
import flag from '../../models/castle-flag.glb?url';
import table from '../../models/castle-table.glb?url';
import jail from '../../models/castle-jail.glb?url';

export const CASTLE_FURNITURE_MODELS = {
  'castle-throne': { url: throne, preload: false },
  'castle-flag': { url: flag, preload: false },
  'castle-table': { url: table, preload: false },
  'castle-jail': { url: jail, preload: false },
};

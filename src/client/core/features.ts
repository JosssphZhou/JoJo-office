// Which of the office's personal parts are on (see shared/features.ts): what the server's page says, read
// once before the office is built. Without the page's word (Node tests, the dev server without the plugin
// in vite.config.ts) they are all off.
import { FEATURES_GLOBAL, NO_FEATURES, parseFeatures, type OfficeFeatures } from '../../shared/features';

export const features: OfficeFeatures = typeof window === 'undefined' ? NO_FEATURES : parseFeatures((window as unknown as Record<string, unknown>)[FEATURES_GLOBAL]);

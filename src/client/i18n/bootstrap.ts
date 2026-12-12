import { getLanguage, tr } from './index';
import { translatePage } from './page';

// The HTML entry runs this once, before its application module.
translatePage(document, tr, getLanguage());

// The four pictures, west to east. Each name is localized when we draw its brass plate.
import { tr } from '../../i18n';
import cat from './images/showcase-cat.webp?url';
import courier from './images/showcase-courier.webp?url';
import office from './images/showcase-office.webp?url';
import dog from './images/showcase-dog.webp?url';

export const SHOWCASE_PRODUCTS = [
  { name: () => tr('Kapi'), url: cat },
  { name: () => tr('Courier'), url: courier },
  { name: () => tr('Office'), url: office },
  { name: () => tr('Buli'), url: dog },
] as const;

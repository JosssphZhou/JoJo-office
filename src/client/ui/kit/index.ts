// The office's interface kit: the theme and component styles (theme.css, components.css) and the icons. A window
// imports from here, which brings the styles with it, and uses the `ui-` class names. See docs/界面设计.md.
import './type.css';
import './theme.css';
import './components.css';
import { h } from '../dom';
import { icon, type IconName, type IconOptions } from './icons';

export { icon, iconSvg, ICONS, ICON_STROKE, type IconName, type IconOptions } from './icons';

/** What goes inside a button or a row: an icon, then its words. Spread it into `h()`'s children. */
export function withIcon(name: IconName, text: string, options?: IconOptions): (Node | string)[] {
  return [icon(name, options), text];
}

/** A key hint in a small box, like `esc`. */
export function kbd(text: string): HTMLElement {
  return h('kbd.ui-kbd', {}, text);
}

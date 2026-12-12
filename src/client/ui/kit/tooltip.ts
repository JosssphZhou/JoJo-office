import { h } from '../dom';
import './tooltip.css';

/** An icon's label, shown only while hovered or focused, and read by assistive technology. */
export function tooltip(content: Node, label: string): HTMLElement {
  const text = h('span.ui-tooltip-text', { popover: 'manual', role: 'tooltip', 'aria-hidden': 'true' }, label);
  const el = h('span.ui-tooltip', { tabindex: 0, role: 'img', 'aria-label': label }, content, text);
  const show = () => {
    // The top layer lets a tooltip escape the sidebar's scrolling clip.
    text.showPopover();
    const anchor = el.getBoundingClientRect(), box = text.getBoundingClientRect();
    text.style.left = `${Math.max(8, Math.min(anchor.right - box.width, innerWidth - box.width - 8))}px`;
    const below = anchor.bottom + 8;
    text.style.top = `${Math.max(8, below + box.height <= innerHeight - 8 ? below : anchor.top - box.height - 8)}px`;
  };
  const hide = () => { if (!el.matches(':hover, :focus-visible')) text.hidePopover(); };
  el.addEventListener('pointerenter', show);
  el.addEventListener('pointerleave', hide);
  el.addEventListener('focus', show);
  el.addEventListener('blur', hide);
  return el;
}

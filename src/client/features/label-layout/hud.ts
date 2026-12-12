import type { Box } from './layout';

/** Opaque HUD surfaces reserve their whole panel, including its ledge shadow, in canvas CSS pixels. */
const PANELS = '.project, .dock-btn, .needs-you, .hud-menu, .floor-menu, .side section.panel, #hint, .ui-toast, .chat input';
export function hudBoxes(canvas: HTMLCanvasElement): Box[] {
  const origin = canvas.getBoundingClientRect();
  return [...document.querySelectorAll<HTMLElement>(PANELS)].flatMap(el => {
    if (el.closest('.hidden, .hud-off') || getComputedStyle(el).visibility !== 'visible') return [];
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return [];
    return [{left:r.left-origin.left-4,top:r.top-origin.top-4,width:r.width+8,height:r.height+12}];
  });
}

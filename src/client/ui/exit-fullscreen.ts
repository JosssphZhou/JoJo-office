/**
 * ☰ → Exit full screen, in the Mac client while its window is fullscreen: that fullscreen hides the menu bar, so the
 * menu is a way out besides ⌃⌘F (see desktop/fullscreen.mjs). A browser has its own and never shows it.
 */
import { tr } from '../i18n';
import type { HudAction } from './menu';
import { DESKTOP_FULLSCREEN_ATTR } from '../features/idlecursor/logic';

declare global {
  interface Window {
    /** The Mac client's (desktop/preload.cjs). */
    officeFullscreen?: { exit(): Promise<void> };
  }
}

export function exitFullscreenAction(): HudAction {
  return {
    id: 'exit-fullscreen',
    icon: 'log-out',
    label: tr("Exit full screen"),
    section: 'Office',
    key: '⌃⌘F',
    shown: () => !!window.officeFullscreen && document.documentElement.hasAttribute(DESKTOP_FULLSCREEN_ATTR),
    run: () => void window.officeFullscreen?.exit().catch(() => {}),
  };
}

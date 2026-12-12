/**
 * The pointer in fullscreen: over the scene it goes once the mouse has rested a moment, and comes back when
 * it moves or a window opens (see IdleCursor). It's only ever hidden over the scene, so a window, the menu or
 * the HUD always has it.
 */
import type { Ctx } from '../../core/context';
import type { Parts } from '../../core/parts';
import { modalOpen, onModalChange } from '../../ui/dom';
import { DESKTOP_FULLSCREEN_EVENT, IdleCursor, fullscreenNow } from './logic';
import './ui.css';

/** Listens for the mouse, windows opening and closing, and fullscreen coming and going. */
export function installIdleCursor(ctx: Ctx, parts: Pick<Parts, 'emotes' | 'ping'>) {
  const cursor = new IdleCursor({
    fullscreen: () => fullscreenNow(document, window),
    busy: () => modalOpen() || parts.emotes.emoteWheel.isOpen || parts.ping.gesture.open,
    hide: (hidden) => ctx.canvas.classList.toggle('cursor-idle', hidden),
  });
  // Captured, so a window or the ping wheel taking the event doesn't keep it from here. A finger has no pointer.
  const moved = (e: PointerEvent) => e.pointerType === 'mouse' && cursor.moved();
  window.addEventListener('pointermove', moved, true);
  window.addEventListener('pointerdown', moved, true);
  onModalChange(() => cursor.changed());
  document.addEventListener('fullscreenchange', () => cursor.changed());
  window.addEventListener('resize', () => cursor.changed());
  window.addEventListener(DESKTOP_FULLSCREEN_EVENT, () => cursor.changed());
  cursor.changed();
}

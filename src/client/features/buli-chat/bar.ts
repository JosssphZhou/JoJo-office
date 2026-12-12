// A conversation stays open while you walk. Only typing opens a modal: the office's focus handling
// then protects keys and releases the mouse. Sending, or touching the scene, hands control back.
import './ui.css';
import type { Ctx } from '../../core/context';
import { tr } from '../../i18n';
import { h, modalOpen, openModal, type Modal } from '../../ui/dom';
import { icon } from '../../ui/kit';

export interface TalkBar {
  readonly closed: boolean;
  readonly editing: boolean;
  /** The persistent, click-through layer for the reply. */
  readonly layer: HTMLElement;
  readonly bounds: DOMRect;
  close(): void;
  focus(): void;
  waiting(on: boolean): void;
}

export interface TalkBarOptions {
  name: string;
  /** False opens it between lines, mouse-look kept: how a spoken call opens it. */
  typing?: boolean;
  send(text: string): void;
  onClose(): void;
}

const MAX_TEXT = 200;

export function openTalkBar(ctx: Ctx, o: TalkBarOptions): TalkBar {
  const input = h('input.buli-input', { type: 'text', maxlength: String(MAX_TEXT), autocomplete: 'off', enterkeyhint: 'send', 'aria-label': o.name });
  const x = h('button.buli-close.close', { type: 'button', 'aria-label': tr('Close'), title: tr('Close (Esc)') }, icon('close', { size: 14 }));
  const keycap = h('kbd.buli-enter', { 'aria-hidden': 'true' }, 'Enter');
  const el = h(
    'div.buli-bar',
    { role: 'dialog', 'aria-label': o.name },
    h('div.buli-plaque', {}, h('span.buli-crest', {}, icon('dog', { size: 18 })), h('span.buli-name', {}, o.name)),
    input, keycap, x,
  );
  const layer = h('div.buli-layer', {}, el);
  document.getElementById('modal-root')!.append(layer);
  let closed = false;
  let busy = false;
  let editing = false;
  let handingBack = false;
  let modal: Modal | null = null;

  const keyboard = () => {
    const vv = window.visualViewport;
    const covered = vv ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0;
    el.style.setProperty('--buli-keyboard', `${covered}px`);
  };

  function close(settle = false) {
    if (closed) return;
    closed = true;
    const wasEditing = editing;
    input.blur();
    modal?.close();
    layer.remove();
    window.removeEventListener('pointerdown', onScene, true);
    window.removeEventListener('keydown', onKey, true);
    window.visualViewport?.removeEventListener('resize', keyboard);
    window.visualViewport?.removeEventListener('scroll', keyboard);
    o.onClose();
    if (!wasEditing && !modalOpen()) {
      ctx.canvas.focus({ preventScroll: true });
      ctx.player.lock(settle);
    }
  }

  function focus() {
    if (closed || editing || modalOpen()) return;
    editing = true;
    keycap.textContent = 'Enter';
    modal = openModal(el, {
      doing: o.name,
      backdropCloses: false,
      onClose() {
        modal = null;
        if (!handingBack) close();
        editing = false;
      },
    });
    modal.backdrop.classList.add('buli-backdrop');
    input.focus({ preventScroll: true });
    keyboard();
  }

  function resume() {
    if (!modal || closed) return;
    input.blur();
    handingBack = true;
    modal.close();
    handingBack = false;
    layer.append(el);
    keycap.textContent = 'P';
    // openModal's focus listener restores mouse-look after this same event.
  }

  function onScene(e: PointerEvent) {
    if (e.target === ctx.canvas) resume();
  }
  function onKey(e: KeyboardEvent) {
    // A modal owns its own Esc, including while typing; only the walking overlay handles it here.
    if (editing || modalOpen() || e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    close();
  }
  window.addEventListener('pointerdown', onScene, true);
  window.addEventListener('keydown', onKey, true);
  window.visualViewport?.addEventListener('resize', keyboard);
  window.visualViewport?.addEventListener('scroll', keyboard);
  x.addEventListener('click', () => close(true));
  input.addEventListener('focus', focus);
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    const text = input.value.trim();
    if (busy || !text) return;
    input.value = '';
    o.send(text);
    resume();
  });

  if (o.typing === false) keycap.textContent = 'P';
  else focus();
  return {
    get closed() { return closed; },
    get editing() { return editing; },
    get bounds() { return el.getBoundingClientRect(); },
    layer,
    close,
    focus,
    waiting(on) {
      busy = on;
      el.classList.toggle('waiting', on);
    },
  };
}

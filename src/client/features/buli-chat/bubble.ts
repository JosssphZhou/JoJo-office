// The dog's speech bubble while you talk with it: a cream bubble with a tail, over its head on the screen, that
// follows it about. Three dots bob in it while it thinks; its line types itself out; asleep, the bubble goes grey.
// It's drawn over the office rather than in it, as only the one talking hears the dog. Off the edge of the
// screen it stays at the edge, tail hidden, so the line can still be read.
import * as THREE from 'three';
import { h } from '../../ui/dom';

export type BubbleLook = 'thinking' | 'saying' | 'asleep';

/** How long each character takes to appear (ms). */
const TYPE_MS = 45;
/** Room kept clear at the screen's edges (px). */
const EDGE = 12;

export class Bubble {
  readonly el = h('div.buli-bubble', { 'aria-live': 'polite' });
  private line = h('p.buli-line');
  private dots = h('span.buli-dots', {}, h('i'), h('i'), h('i'));
  private full: string[] = [];
  private shown = 0;
  private timer = 0;
  private at = new THREE.Vector3();

  constructor(layer: HTMLElement) {
    this.el.append(h('span.buli-shape', {}, h('span.buli-tail')), this.dots, this.line);
    this.el.hidden = true;
    layer.append(this.el);
  }

  show(look: BubbleLook, text = '') {
    // A spoken line comes in pieces: the next piece carries on typing where the last one got to.
    const more = look === 'saying' && !this.el.hidden && this.el.dataset.look === 'saying' && text.startsWith(this.full.join(''));
    this.el.hidden = false;
    this.el.dataset.look = look;
    this.dots.hidden = look !== 'thinking';
    this.line.hidden = look === 'thinking';
    clearInterval(this.timer);
    this.full = [...text];
    if (!more) {
      this.shown = 0;
      this.line.textContent = '';
    }
    if (look === 'thinking') return;
    this.timer = window.setInterval(() => {
      this.line.textContent = this.full.slice(0, ++this.shown).join('');
      if (this.shown >= this.full.length) clearInterval(this.timer);
    }, TYPE_MS);
  }

  /** Over `head` (in the world) as `camera` sees it, on a canvas `width` by `height` CSS pixels. */
  place(head: THREE.Vector3, camera: THREE.Camera, width: number, height: number, topEdge = 0, bottomEdge = height) {
    if (this.el.hidden) return;
    const p = this.at.copy(head).project(camera);
    // Behind the camera, a point projects mirrored: put it below the screen instead.
    const behind = p.z > 1;
    let x = (p.x * 0.5 + 0.5) * width;
    let y = behind ? height : (-p.y * 0.5 + 0.5) * height;
    const w = this.el.offsetWidth;
    const hgt = this.el.offsetHeight;
    const left = Math.min(Math.max(x - w / 2, EDGE), width - w - EDGE);
    const top = Math.max(topEdge + EDGE, Math.min(y - hgt, bottomEdge - hgt - EDGE));
    x = Math.min(Math.max(x - left, 22), w - 22);
    this.el.classList.toggle('adrift', behind || top !== y - hgt || left !== (p.x * 0.5 + 0.5) * width - w / 2);
    this.el.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
    this.el.style.setProperty('--tail-x', `${Math.round(x)}px`);
  }

  dispose() {
    clearInterval(this.timer);
    this.el.remove();
  }
}

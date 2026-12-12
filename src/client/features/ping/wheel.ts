/*
 * The ping wheel, drawn in SVG: eight slices round a dead zone, the long ones at the
 * compass points and the short ones between.
 * Reuses code from lolPing (MIT, darrenprx): src/renderer/overlay/wheel.ts, https://github.com/darrenprx/lolPing
 * Copyright (c) 2026 Danrui Meng. MIT License: https://github.com/darrenprx/lolPing/blob/main/LICENSE
 * Changed for the office: its own icons (or the original files, see kinds.ts), the words in the middle
 * from the dictionary, the slice's name there while the pointer is on it, and a mark where the pointer
 * is while the mouse is captured (there's no cursor then).
 */
import { PING_KINDS } from '../../../shared/ping';
import { tr } from '../../i18n';
import { WHEEL } from './geometry';
import { PING_LOOK } from './kinds';

const NS = 'http://www.w3.org/2000/svg';

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent: Element): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  parent.append(e);
  return e;
}

const polar = (r: number, deg: number): [number, number] => [r * Math.cos((deg * Math.PI) / 180), r * Math.sin((deg * Math.PI) / 180)];

function sector(r0: number, r1: number, a0: number, a1: number): string {
  const [x0, y0] = polar(r0, a0);
  const [x1, y1] = polar(r1, a0);
  const [x2, y2] = polar(r1, a1);
  const [x3, y3] = polar(r0, a1);
  return `M${x0},${y0} L${x1},${y1} A${r1},${r1} 0 0 1 ${x2},${y2} L${x3},${y3} A${r0},${r0} 0 0 0 ${x0},${y0}Z`;
}

export interface WheelArt {
  /** The picture on each slice, in PING_KINDS order. */
  icons: readonly string[];
  /** A picture over the words in the middle, if there is one. */
  center?: string;
}

export class Wheel {
  readonly svg: SVGSVGElement;
  private readonly wedges: SVGPathElement[] = [];
  private readonly icons: SVGImageElement[] = [];
  private centerTxt!: SVGTextElement;
  private centerImg!: SVGImageElement;
  private aimLine!: SVGLineElement;
  private aimDot!: SVGCircleElement;
  private hot = -1;

  constructor(art: WheelArt) {
    this.svg = document.createElementNS(NS, 'svg');
    this.svg.setAttribute('class', 'ping-wheel');
    this.svg.setAttribute('viewBox', '-300 -300 600 600');
    this.svg.setAttribute('aria-hidden', 'true');
    this.build(art);
  }

  /** Puts other pictures on it (the original files turned on or off in Settings). */
  setArt(art: WheelArt) {
    this.icons.forEach((icon, i) => icon.setAttribute('href', art.icons[i]));
    if (art.center) this.centerImg.setAttribute('href', art.center);
    else this.centerImg.removeAttribute('href');
    this.centerImg.style.display = art.center ? '' : 'none';
  }

  /** Opens it with its middle at (x, y) on the screen, drawn `scale` times its size. */
  open(x: number, y: number, scale: number, captured: boolean) {
    this.svg.style.left = `${x}px`;
    this.svg.style.top = `${y}px`;
    this.svg.style.setProperty('--wheel-scale', String(scale));
    this.svg.classList.toggle('captured', captured);
    this.setHot(-1);
    this.aimAt(0, 0);
    this.svg.classList.add('open');
  }

  close() {
    this.svg.classList.remove('open');
    this.setHot(-1);
  }

  /** Where the pointer is from the middle (wheel pixels), and the slice it's on (-1 for none). */
  point(x: number, y: number, slice: number) {
    this.aimAt(x, y);
    this.setHot(slice);
  }

  private aimAt(x: number, y: number) {
    this.aimLine.setAttribute('x2', String(x));
    this.aimLine.setAttribute('y2', String(y));
    this.aimDot.setAttribute('cx', String(x));
    this.aimDot.setAttribute('cy', String(y));
  }

  private setHot(i: number) {
    if (i === this.hot) return;
    if (this.hot >= 0) {
      this.wedges[this.hot].setAttribute('fill-opacity', '0');
      this.icons[this.hot].classList.remove('hot');
    }
    this.hot = i;
    if (i >= 0) {
      this.wedges[i].setAttribute('fill-opacity', '0.55');
      this.icons[i].classList.add('hot');
    }
    this.centerTxt.textContent = i >= 0 ? tr(PING_LOOK[PING_KINDS[i]].label) : tr('Ping');
    this.centerTxt.classList.toggle('named', i >= 0);
  }

  private build(art: WheelArt) {
    const { innerR, outerR, extR, iconR, iconSize } = WHEEL;
    const svg = this.svg;
    el('defs', {}, svg).innerHTML = `
      <radialGradient id="lp-ext" cx="0" cy="0" r="${extR}" gradientUnits="userSpaceOnUse">
        <stop offset="${outerR / extR}" stop-color="#5c6066" stop-opacity=".55"/><stop offset="1" stop-color="#5c6066" stop-opacity="0"/></radialGradient>
      <radialGradient id="lp-ring" cx="0" cy="0" r="${outerR}" gradientUnits="userSpaceOnUse">
        <stop offset="${innerR / outerR}" stop-color="#2a2d31"/><stop offset="1" stop-color="#4a4e54"/></radialGradient>
      <radialGradient id="lp-hot" cx="0" cy="0" r="${extR}" gradientUnits="userSpaceOnUse">
        <stop offset="${innerR / extR}" stop-color="#8a8f96"/><stop offset="${outerR / extR}" stop-color="#9aa0a8"/>
        <stop offset="1" stop-color="#9aa0a8" stop-opacity="0"/></radialGradient>
      <radialGradient id="lp-core" cx="0" cy="-10" r="${innerR}" gradientUnits="userSpaceOnUse">
        <stop offset="0" stop-color="#2c5d60"/><stop offset="1" stop-color="#11292c"/></radialGradient>`;

    PING_KINDS.forEach((_, i) => {
      const mid = -90 + i * 45;
      if (i % 2 === 0) el('path', { d: sector(outerR, extR, mid - 22.5, mid + 22.5), fill: 'url(#lp-ext)' }, svg);
    });
    el('circle', { r: (innerR + outerR) / 2, fill: 'none', stroke: 'url(#lp-ring)', 'stroke-width': outerR - innerR, opacity: 0.92 }, svg);
    PING_KINDS.forEach((_, i) => {
      const mid = -90 + i * 45;
      const reach = i % 2 === 0 ? extR : outerR;
      this.wedges.push(el('path', { d: sector(innerR, reach, mid - 22.5, mid + 22.5), fill: 'url(#lp-hot)', 'fill-opacity': 0, class: 'wedge' }, svg));
      const [x0, y0] = polar(innerR, mid - 22.5);
      const [x1, y1] = polar(outerR, mid - 22.5);
      el('line', { x1: x0, y1: y0, x2: x1, y2: y1, stroke: '#a08a5c', 'stroke-opacity': 0.45, 'stroke-width': 1.2 }, svg);
    });
    PING_KINDS.forEach((_, i) => {
      const [ix, iy] = polar(iconR, -90 + i * 45);
      this.icons.push(el('image', { href: art.icons[i], x: ix - iconSize / 2, y: iy - iconSize / 2, width: iconSize, height: iconSize, class: 'icon' }, svg));
    });

    el('circle', { r: innerR + 4, fill: 'none', stroke: '#1a1a1a', 'stroke-width': 6, opacity: 0.6 }, svg);
    el('circle', { r: innerR, fill: 'url(#lp-core)', stroke: '#c8aa6e', 'stroke-width': 3 }, svg);
    el('circle', { r: innerR - 7, fill: 'none', stroke: '#8a7448', 'stroke-width': 1, opacity: 0.6 }, svg);
    this.centerImg = el('image', { x: -20, y: -58, width: 40, height: 40 }, svg);
    this.centerTxt = el('text', { x: 0, y: 6, 'text-anchor': 'middle', class: 'center-txt' }, svg);
    el('text', { x: 6, y: 50, 'text-anchor': 'middle', class: 'back-txt' }, svg).textContent = tr('Cancel');
    const mouse = el('g', { opacity: 0.55, transform: 'translate(-34,38)' }, svg);
    el('rect', { x: 0, y: 0, width: 11, height: 16, rx: 5.5, fill: 'none', stroke: '#6c7a7c', 'stroke-width': 1.3 }, mouse);
    el('path', { d: 'M5.5,0 V7 H11 V5.5 A5.5,5.5 0 0 0 5.5,0Z', fill: '#6c7a7c' }, mouse);
    // Where the pointer is, while the mouse is captured.
    this.aimLine = el('line', { x1: 0, y1: 0, x2: 0, y2: 0, class: 'aim-line' }, svg);
    this.aimDot = el('circle', { r: 6, class: 'aim-dot' }, svg);
    this.setHot(-1);
    this.setArt(art);
  }
}

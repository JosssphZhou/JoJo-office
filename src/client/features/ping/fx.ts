/*
 * A ping where it landed: the art pops up (or All In's two halves clash), rings go out, a glow lies on
 * the ground under it, and it bobs until its time is up. Drawn over the scene at the point it landed
 * on, followed every frame, smaller the further away it is.
 * Reuses code from lolPing (MIT, darrenprx): src/renderer/overlay/pingFx.ts, https://github.com/darrenprx/lolPing
 * Copyright (c) 2026 Danrui Meng. MIT License: https://github.com/darrenprx/lolPing/blob/main/LICENSE
 */
import * as THREE from 'three';
import { PING_LIFE_MS } from '../../../shared/ping';

/** How big a ping is drawn (px) from NEAR meters away; it shrinks further off, down to MIN_SCALE. */
const SIZE = 110;
const NEAR = 6;
const MIN_SCALE = 0.4;
const MAX_SCALE = 1.2;

export interface PingArt {
  /** One picture, or All In's two halves. */
  art: readonly string[];
  color: string;
  /** Shown if a picture won't load (an original file missing from the folder). */
  fallback: readonly string[];
}

interface Live {
  root: HTMLElement;
  /** Where it is now: the point it landed on, or what it landed on, which may be moving. */
  where: (out: THREE.Vector3) => THREE.Vector3;
  until: number;
}

const div = (cls: string): HTMLDivElement => {
  const d = document.createElement('div');
  d.className = cls;
  return d;
};

function img(src: string, fallback: string | undefined, cls = ''): HTMLImageElement {
  const el = document.createElement('img');
  if (cls) el.className = cls;
  el.alt = '';
  el.draggable = false;
  el.src = src;
  el.onerror = () => {
    el.onerror = null;
    if (fallback) el.src = fallback;
  };
  return el;
}

/** The pings showing now, on a layer over the scene. */
export class PingFx {
  readonly layer = div('ping-layer');
  private live: Live[] = [];
  private readonly v = new THREE.Vector3();

  get count(): number {
    return this.live.length;
  }

  add(look: PingArt, where: Live['where'], now: number) {
    const root = div('ping');
    root.style.setProperty('--c', look.color);
    root.style.setProperty('--size', `${SIZE}px`);
    root.style.setProperty('--dur', `${PING_LIFE_MS / 1000}s`);
    root.append(div('ground'), div('ring'), div('ring r2'), div('ring r3'));
    const art = div('art');
    if (look.art.length === 2) {
      const clash = div('clash');
      clash.append(img(look.art[0], look.fallback[0], 'a1'), img(look.art[1], look.fallback[1], 'a2'));
      art.append(clash, div('flash'));
    } else {
      const pop = div('pop');
      pop.append(img(look.art[0], look.fallback[0]));
      art.append(pop);
    }
    root.append(art);
    this.layer.append(root);
    this.live.push({ root, where, until: now + PING_LIFE_MS + 150 });
  }

  /** Puts each ping over where it is on the screen, and takes away the ones whose time is up. */
  update(camera: THREE.Camera, width: number, height: number, now: number) {
    if (!this.live.length) return;
    camera.updateMatrixWorld();
    const eye = camera.getWorldPosition(new THREE.Vector3());
    this.live = this.live.filter((p) => {
      if (now >= p.until) {
        p.root.remove();
        return false;
      }
      const at = p.where(this.v);
      const dist = at.distanceTo(eye);
      at.project(camera);
      // Behind you, it isn't drawn.
      const shown = at.z < 1 && at.z > -1;
      p.root.style.display = shown ? '' : 'none';
      if (shown) {
        const scale = THREE.MathUtils.clamp(NEAR / Math.max(dist, 0.1), MIN_SCALE, MAX_SCALE);
        p.root.style.transform = `translate(${((at.x + 1) / 2) * width}px, ${((1 - at.y) / 2) * height}px) scale(${scale.toFixed(3)})`;
      }
      return true;
    });
  }

  clear() {
    for (const p of this.live) p.root.remove();
    this.live = [];
  }
}

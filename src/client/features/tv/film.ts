import { tr } from '../../i18n';
/**
 * The explainer film on the lobby's TV (logic.ts says when E puts it on): the same film the projector in
 * the meeting room shows, the pinned one or the newest explainer (GET /projector/latest, see server/projector/).
 * Put on, it plays on the TV with no sound, on a loop, as large as fits with dark bars beside it, never
 * stretched or cut; full screen (watch) it plays from the start with sound until ✕ or Esc. It only decodes
 * while the TV is in view in the lobby and nobody's screen is shared on it (a share wins the TV, hold);
 * leaving the lobby takes it off. Only while the projector's films are on (shared/features.ts).
 */
import * as THREE from 'three';
import { TV } from '../../../shared/layout';
import type { Ctx } from '../../core/context';
import { features } from '../../core/features';
import { store } from '../../state';
import { h, openModal } from '../../ui/dom';
import { FILM_FLOOR } from './logic';

/** How often the page asks which film to show while it's in the lobby, and how often it looks whether the TV is in view (ms). */
const ASK_MS = 30_000;
const LOOK_MS = 250;
/** How long the TV can be out of view before the film pauses (ms). */
const PAUSE_AFTER_MS = 1_000;
/** What shows round the film on the TV. */
const BARS = '#16171d';

interface Latest {
  none?: true;
  url?: string;
}

export interface TvFilm {
  /** The TV can play films here: the lobby, with the explainer films on. */
  here(): boolean;
  /** There's a film to play. */
  ready(): boolean;
  /** The film is up on the TV. */
  playing(): boolean;
  /** Puts the film on the TV, from the start. */
  play(): void;
  /** The film full screen with sound; it stays on the TV after. */
  watch(): void;
  /** A shared screen is on the TV (true): the film waits, hidden, until it isn't. */
  hold(held: boolean): void;
}

export function installTvFilm(ctx: Ctx, screen: THREE.Mesh): TvFilm {
  // The film, playing with no sound on a loop: the page's own video element, out of sight, drawn on a
  // picture in front of the TV's screen sized to the film, over a dark backing the size of the screen.
  const video = document.createElement('video');
  video.muted = true;
  video.loop = true;
  video.playsInline = true;
  video.preload = 'auto';
  Object.assign(video.style, { position: 'fixed', left: '0', top: '0', width: '2px', height: '2px', opacity: '0.01', pointerEvents: 'none' });
  document.body.appendChild(video);
  const texture = new THREE.VideoTexture(video);
  texture.colorSpace = THREE.SRGBColorSpace;
  const group = new THREE.Group();
  group.visible = false;
  const backing = new THREE.Mesh(new THREE.PlaneGeometry(TV.width, TV.height), new THREE.MeshBasicMaterial({ color: BARS, toneMapped: false }));
  backing.position.z = 0.002;
  const picture = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }));
  picture.position.z = 0.004;
  group.add(backing, picture);
  screen.add(group);
  /** The picture as large as fits on the TV at the film's own shape. */
  function fit() {
    const shape = video.videoWidth / video.videoHeight;
    if (!Number.isFinite(shape) || shape <= 0) return;
    const wide = shape > TV.width / TV.height;
    picture.scale.set(wide ? TV.width : TV.height * shape, wide ? TV.width / shape : TV.height, 1);
  }
  video.addEventListener('loadedmetadata', fit);

  /** The film the server names (none until it has said), whether it's put on, held off by a share, or up full screen. */
  let film: string | undefined;
  let on = false;
  let held = false;
  let viewing = false;
  const here = () => features.projector && store.floor === FILM_FLOOR && ctx.inOffice() && !ctx.upTop() && !ctx.trip();
  const show = () => {
    group.visible = on && !held && video.readyState >= 2 && !video.error;
  };
  video.addEventListener('loadeddata', () => {
    fit();
    show();
  });
  video.addEventListener('error', show);

  /** Loads `url` from its start (what's on the TV shows once it has a frame). */
  function load(url: string) {
    video.src = url;
    video.load();
  }
  /** Takes the film off the TV (left the lobby, or the film went). */
  function stop() {
    on = false;
    group.visible = false;
    video.pause();
    video.removeAttribute('src');
    video.load();
  }

  let askTimer: ReturnType<typeof setTimeout> | undefined;
  let asked = false;
  async function ask() {
    clearTimeout(askTimer);
    asked = true;
    if (!here() || document.hidden) return;
    try {
      const res = await fetch('/projector/latest', { cache: 'no-store' });
      // Anything but a film named (none, refused, not there) is no film: nothing to say beyond the hint.
      const latest = res.ok ? ((await res.json()) as Latest) : { none: true as const };
      const next = latest.none ? undefined : latest.url;
      if (next !== film) {
        film = next;
        if (on && film) load(film);
        else if (on) stop();
      }
    } catch {
      // the server is away for a moment: what is on stays on
    }
    askTimer = setTimeout(ask, ASK_MS);
  }

  // Playing only while it can be seen: in the lobby, the TV in the camera's view, the tab showing, no share on
  // it and nobody watching it full screen. Out of sight a second, it pauses. Off the lobby it comes off.
  const frustum = new THREE.Frustum();
  const viewProj = new THREE.Matrix4();
  const inView = () => {
    frustum.setFromProjectionMatrix(viewProj.multiplyMatrices(ctx.camera.projectionMatrix, ctx.camera.matrixWorldInverse));
    return frustum.intersectsObject(screen);
  };
  let nextLook = 0;
  let seenAt = -Infinity;
  let wasHere = false;
  ctx.ticks.add('render', ({ now }) => {
    if (now < nextLook) return;
    nextLook = now + LOOK_MS;
    const isHere = here();
    if (isHere !== wasHere) {
      wasHere = isHere;
      if (isHere) void ask();
      else {
        clearTimeout(askTimer);
        asked = false;
        if (on) stop();
      }
    }
    if (!on) return;
    const watch = isHere && !held && !viewing && !document.hidden && inView();
    if (watch) {
      seenAt = now;
      if (video.paused) void video.play().catch(() => {});
    } else if (!video.paused && now - seenAt > PAUSE_AFTER_MS) video.pause();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) video.pause();
    else if (here() && asked) void ask();
  });

  function play() {
    if (!film || !here()) return;
    on = true;
    load(film);
    show();
    void video.play().catch(() => {});
  }

  function watch() {
    if (!film || !here()) return;
    if (!on) play();
    viewing = true;
    video.pause();
    const big = h('video', { autoplay: true, playsinline: true, controls: true, src: film }) as HTMLVideoElement;
    const el = h('div.modal.viewer', { role: 'dialog', 'aria-label': tr("The latest explainer video") }, h('header', {}, h('h2', {}, tr("The latest explainer video"))), big);
    openModal(el, {
      doing: tr("🎬 watching the explainer video"),
      onClose: () => {
        viewing = false;
        big.pause();
        big.removeAttribute('src');
        big.load();
      },
    });
    void big.play().catch(() => {});
  }

  function hold(next: boolean) {
    if (next === held) return;
    held = next;
    if (held) video.pause();
    show();
  }

  // Debug handle, for checking the TV from the console and in screenshots.
  const state = () => ({ here: here(), film, on, held, viewing, shown: group.visible, paused: video.paused, time: +video.currentTime.toFixed(2) });
  (window as unknown as Record<string, unknown>).__tvFilm = { state, play, watch };

  return { here, ready: () => !!film, playing: () => on, play, watch, hold };
}

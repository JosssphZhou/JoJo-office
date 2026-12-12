import { visiting } from '../../shared/visitor';
import { tr } from '../../i18n';
/**
 * The projector: the screen pulled down on the meeting room's east wall plays the film the server picks
 * (the pinned one, or the newest explainer) on a loop with no sound, as large as fits with dark bars
 * beside it, never stretched or cut. Click it (or press E in front of it) and the film plays full screen
 * with sound from the start until you press Esc, the projector's beam lit meanwhile.
 *
 * The screen only decodes while you're on the meeting room's level of the floor (not up in the loft,
 * down in the garage, on the roof or between floors) and it's in view: otherwise the film is paused.
 *
 * The server says which film to show (GET /projector/latest, see server/projector/) and streams it
 * with Range. This asks every 30 seconds, so a new film from the video pipeline replaces the old one
 * on its own. In the overview the click is read from the canvas, since the overview takes the mouse
 * from the office's own click handling.
 */
import * as THREE from 'three';
import { LOFT } from '../../../shared/layout';
import type { Ctx } from '../../core/context';
import { hintTitle, key, onE } from '../../core/hint';
import { OVERVIEW } from '../overview';
import { SCREEN } from './world';
import { openModal, type Modal } from '../../ui/dom';
import './ui.css';

// The kinds of thing you can use that this defines (see InteractKinds in world/types.ts).
declare module '../../world/types' {
  interface InteractKinds {
    projector: true;
  }
}

/** How often the page asks which film to show. */
const ASK_MS = 30_000;
/** How often the page looks whether the screen is in view, and how long it's been out before the film pauses (ms). */
const LOOK_MS = 250;
const PAUSE_AFTER_MS = 1_000;
/** What shows round the film on the screen. */
const BARS = '#16171d';

interface Latest {
  none?: true;
  name?: string;
  url?: string;
}

/** The blank screen, while there's no film to play or it can't be played. No words. */
function blank(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 36;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f4f4f2';
  g.fillRect(0, 0, 64, 36);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function installProjector(ctx: Ctx) {
  const projector = ctx.office.projector;
  if (!projector || visiting()) return;
  const p = projector;

  // ---- The screen ---------------------------------------------------------------------------------------
  // The film, playing with no sound on a loop: the page's own video element, out of sight, drawn on a
  // picture in front of the screen sized to the film. The screen round it goes dark.
  const video = document.createElement('video');
  video.muted = true;
  video.loop = true;
  video.playsInline = true;
  video.preload = 'auto';
  Object.assign(video.style, { position: 'fixed', left: '0', top: '0', width: '2px', height: '2px', opacity: '0.01', pointerEvents: 'none' });
  document.body.appendChild(video);
  const texture = new THREE.VideoTexture(video);
  texture.colorSpace = THREE.SRGBColorSpace;
  const picture = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }));
  picture.position.z = 0.002;
  picture.visible = false;
  p.screen.add(picture);
  const empty = blank();
  const mat = p.screen.material;
  mat.toneMapped = false;
  /** The film on the screen, or the blank screen. */
  const show = (on: boolean) => {
    picture.visible = on;
    mat.color.set(on ? BARS : '#ffffff');
    mat.map = on ? null : empty;
    mat.needsUpdate = true;
  };
  show(false);
  /** The picture as large as fits on the screen at the film's own shape: a tall film gets bars at its sides. */
  function fit() {
    const shape = video.videoWidth / video.videoHeight;
    if (!Number.isFinite(shape) || shape <= 0) return;
    const wide = shape > SCREEN.width / SCREEN.height;
    picture.scale.set(wide ? SCREEN.width : SCREEN.height * shape, wide ? SCREEN.width / shape : SCREEN.height, 1);
  }

  let film: string | undefined;
  const playing = () => video.readyState >= 2 && !video.error;
  video.addEventListener('loadedmetadata', fit);
  video.addEventListener('loadeddata', () => {
    fit();
    show(true);
  });
  video.addEventListener('error', () => show(false));
  /** Makes `url` the film on the screen and the one E plays (or none). */
  function setFilm(url: string | undefined) {
    if (url === film) return;
    film = url;
    show(false);
    if (!url) {
      video.removeAttribute('src');
      video.load();
      return;
    }
    video.src = url;
    video.load();
  }

  // Playing only while it can be seen: on this level of the floor, the screen in the camera's view, the
  // tab showing and nobody watching it full screen. Out of sight a second, it pauses.
  const frustum = new THREE.Frustum();
  const viewProj = new THREE.Matrix4();
  const onLevel = () => {
    const y = ctx.player.pos.y;
    return ctx.inOffice() && !ctx.upTop() && !ctx.trip() && y > -0.5 && y < LOFT.y - 0.5;
  };
  const inView = () => {
    frustum.setFromProjectionMatrix(viewProj.multiplyMatrices(ctx.camera.projectionMatrix, ctx.camera.matrixWorldInverse));
    return frustum.intersectsObject(p.screen);
  };
  let nextLook = 0;
  let seenAt = -Infinity;
  ctx.ticks.add('render', ({ now }) => {
    if (now < nextLook) return;
    nextLook = now + LOOK_MS;
    const watch = !!film && playing() && !isOpen && !document.hidden && onLevel() && inView();
    if (watch) {
      seenAt = now;
      if (video.paused) void video.play().catch(() => {});
    } else if (!video.paused && now - seenAt > PAUSE_AFTER_MS) video.pause();
  });

  let askTimer: ReturnType<typeof setTimeout> | undefined;
  async function ask() {
    clearTimeout(askTimer);
    if (!document.hidden) {
      try {
        const res = await fetch('/projector/latest', { cache: 'no-store' });
        if (res.ok) {
          const latest = (await res.json()) as Latest;
          setFilm(latest.none ? undefined : latest.url);
        }
      } catch {
        // the server is away for a moment: what is playing keeps playing
      }
    }
    askTimer = setTimeout(ask, ASK_MS);
  }
  void ask();
  document.addEventListener('visibilitychange', () => {
    // A hidden tab draws no frames, so the look above won't come round: the film pauses here.
    if (document.hidden) video.pause();
    else void ask();
  });

  // ---- Full screen, with sound ------------------------------------------------------------------------
  const overlay = document.createElement('div');
  overlay.className = 'projector-overlay';
  const big = document.createElement('video');
  big.playsInline = true;
  big.loop = true;
  const close = document.createElement('button');
  close.className = 'projector-close';
  close.textContent = '✕';
  close.title = tr("Close (Esc)");
  const tip = document.createElement('div');
  tip.className = 'projector-tip';
  tip.textContent = tr("Press Esc to exit");
  overlay.append(big, close, tip);
  document.body.appendChild(overlay);
  let isOpen = false;
  let modal: Modal | null = null;
  /** The browser going full screen, which can still be under way when Esc is pressed. */
  let entering: Promise<void> | undefined;
  /** Whether the overlay has been put full screen by the browser, so only that ending closes it (not a late end of an earlier one). */
  let fullscreened = false;

  function open() {
    if (isOpen || !film || !playing()) return;
    isOpen = true;
    video.pause();
    big.src = video.currentSrc || film;
    big.currentTime = 0;
    p.setBeam(true);
    big.muted = false;
    overlay.classList.add('open');
    // Share the office's window lifecycle: suspend walking/orbiting and resume mouse-look on close.
    modal = openModal(overlay, { closeButton: false, onClose: closed });
    void big.play().catch(() => {});
    // The whole screen, where the browser allows it; otherwise the overlay still covers the page.
    entering = overlay.requestFullscreen?.().catch(() => {});
  }
  /** Leaves full screen, if the overlay is closed by now: also when the browser took a while to get there. */
  const leave = () => {
    if (!isOpen && document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  };
  function shut() {
    modal?.close();
  }
  function closed() {
    if (!isOpen) return;
    modal = null;
    isOpen = false;
    fullscreened = false;
    p.setBeam(false);
    big.pause();
    big.removeAttribute('src');
    big.load();
    overlay.classList.remove('open');
    leave();
    void entering?.then(leave);
  }
  close.addEventListener('click', shut);
  // Esc in full screen is the browser's own; it only tells us afterwards.
  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement === overlay) {
      fullscreened = true;
      leave();
    } else if (fullscreened && !document.fullscreenElement) shut();
  });

  // ---- Using it ---------------------------------------------------------------------------------------
  ctx.interactions.define('projector', {
    reach: 7,
    hint: () => ({ k: String(!!film), parts: [hintTitle(tr("🎬 Projector screen")), key('E', film ? tr("Watch full screen with sound") : tr("No explainer video yet"))] }),
    use: onE(() => open()),
  });

  // In the overview the office's own click handling is off, so the screen is clicked here.
  if (OVERVIEW) {
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const onScreen = (e: MouseEvent) => {
      const r = ctx.canvas.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, ctx.camera);
      return ray.intersectObject(p.group, true).length > 0;
    };
    ctx.canvas.addEventListener('click', (e) => {
      if (onScreen(e)) open();
    });
    ctx.canvas.addEventListener('pointermove', (e) => {
      ctx.canvas.style.cursor = onScreen(e) ? 'pointer' : '';
    });
  }
  // Debug handle, for checking the screen from the console and in screenshots.
  const state = () => ({ film, ready: playing(), paused: video.paused, time: +video.currentTime.toFixed(2), onLevel: onLevel(), inView: inView(), open: isOpen });
  (window as any).__projector = { open, shut, setFilm, ask, state, size: SCREEN };
}

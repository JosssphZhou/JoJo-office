/**
 * Pings (reusing code from lolPing, MIT, darrenprx: https://github.com/darrenprx/lolPing): hold ⌥ (Alt)
 * and drag on the office, and a wheel of eight opens; let go on one and it lands where the wheel
 * opened, on the floor, a desk, a worker, a pet or a board. Everyone on your floor sees it pop up there
 * and hears it, visitors too. Our own pictures and sounds, or the original ones when the office has them (see
 * kinds.ts). Settings' sound page turns them down, or off.
 */
import './ui.css';
import * as THREE from 'three';
import { PING_KINDS, type PingEvent, type PingKind } from '../../../shared/ping';
import type { Ctx } from '../../core/context';
import { features } from '../../core/features';
import type { Parts } from '../../core/parts';
import { visiting } from '../../shared/visitor';
import { store } from '../../state';
import { $, modalOpen } from '../../ui/dom';
import { registerPersonalSetting } from '../../ui/settings-sections';
import { pingAimer, pingAnchor, type AimParts } from './aim';
import { PingFx } from './fx';
import { wheelScale } from './geometry';
import { PingGesture } from './gesture';
import { ORIGINAL_CENTER, ORIGINAL_TICK, PING_LOOK, originalImage, originalSound } from './kinds';
import { pingPrefs } from '../../state/ping-prefs';
import { pingSetting } from './settings';
import { Wheel } from './wheel';
import allin from './assets/allin.svg';
import allin1 from './assets/allin-1.svg';
import allin2 from './assets/allin-2.svg';
import assist from './assets/assist.svg';
import danger from './assets/danger.svg';
import enemyvision from './assets/enemyvision.svg';
import missing from './assets/missing.svg';
import onmyway from './assets/onmyway.svg';
import push from './assets/push.svg';
import vision from './assets/vision.svg';

/** Our own pictures: on the wheel, and where it lands (All In's two halves clash). */
const ICONS: Readonly<Record<PingKind, string>> = { danger, push, onmyway, allin, assist, vision, missing, enemyvision };
const ART: Readonly<Record<PingKind, readonly string[]>> = { danger: [danger], push: [push], onmyway: [onmyway], allin: [allin1, allin2], assist: [assist], vision: [vision], missing: [missing], enemyvision: [enemyvision] };

/** The page won't send pings closer together than the office takes them (it drops the rest). */
const SEND_EVERY = 300;

export type PingParts = AimParts & Pick<Parts, 'emotes' | 'telescope'>;

export function installPing(ctx: Ctx, parts: PingParts) {
  // The original pictures and sounds are prepared separately on this computer and not shipped with the office: only an office started with them has them, and never a visitor's.
  // Settings can turn the files from a game installed on this computer on or off (see settings.ts).
  let original = features.pingAssets && !visiting();
  const wheelArt = () => (original ? { icons: PING_KINDS.map((k) => originalImage(PING_LOOK[k].icon)), center: originalImage(ORIGINAL_CENTER) } : { icons: PING_KINDS.map((k) => ICONS[k]) });
  const hud = $('hud');
  const fx = new PingFx();
  hud.prepend(fx.layer);
  const wheel = new Wheel(wheelArt());
  hud.append(wheel.svg);
  function useOriginal(on: boolean) {
    if (visiting() || on === original) return;
    original = on;
    wheel.setArt(wheelArt());
  }
  const aim = pingAimer(ctx, parts);
  const volume = () => pingPrefs().volume / 100;

  // ---- Sending: ⌥ (Alt) and a drag on the office ------------------------------------------------
  // Not while a window's open, you're picking an emote, or something has the camera (the tee, the telescope).
  const free = () => pingPrefs().show && !modalOpen() && !parts.emotes.emoteWheel.isOpen && !parts.telescope.active && !ctx.activities.any('takesCamera');
  const gesture = new PingGesture(free);
  let lastSlice = -1;
  let sentAt = -Infinity;
  /** ⌥ was held for a ping: its key coming up isn't the browser's (on Windows it would focus the menu). */
  let altUsed = false;
  /** A right click stopped the wheel: no menu for it. */
  let swallowMenu = false;

  function end() {
    wheel.close();
    lastSlice = -1;
    ctx.player.mouseLook = !parts.emotes.emoteWheel.isOpen;
  }
  function cancel() {
    if (gesture.cancel()) end();
  }

  function send(kind: PingKind, x: number, y: number) {
    const now = performance.now();
    if (now - sentAt < SEND_EVERY) return;
    sentAt = now;
    const r = ctx.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    const { at, target } = aim(ndc);
    ctx.net.send({ t: 'ping.send', kind, at, target });
  }

  // Captured, before the office's own listeners: a press that starts a ping isn't a click, a look around or a drag of the camera.
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType !== 'mouse' || e.target !== ctx.canvas) return;
      const locked = ctx.player.locked;
      const x = locked ? window.innerWidth / 2 : e.clientX;
      const y = locked ? window.innerHeight / 2 : e.clientY;
      if (!gesture.down({ x, y, alt: e.altKey, button: e.button, locked, scale: wheelScale(window.innerWidth, window.innerHeight) })) return;
      e.preventDefault();
      e.stopPropagation();
      altUsed = true;
      ctx.player.mouseLook = false;
    },
    true,
  );
  window.addEventListener(
    'pointermove',
    (e) => {
      if (!gesture.active) return;
      // A right click while the left button is held comes as a move with the right button down (the
      // left's pointerdown, cancelled, holds back the mouse events): it cancels.
      if (e.buttons & 2) {
        swallowMenu = true;
        return cancel();
      }
      const moved = gesture.move({ x: e.clientX, y: e.clientY, dx: e.movementX, dy: e.movementY });
      if (!moved) return;
      if (moved.opened) wheel.open(gesture.origin.x, gesture.origin.y, gesture.scale, ctx.player.locked);
      if (!gesture.open) return;
      wheel.point(gesture.aim.x, gesture.aim.y, moved.slice);
      if (moved.slice !== lastSlice && moved.slice >= 0) ctx.sound.pingTick(volume() * 0.5, original ? originalSound(ORIGINAL_TICK) : undefined);
      lastSlice = moved.slice;
    },
    true,
  );
  window.addEventListener(
    'pointerup',
    (e) => {
      if (!gesture.active || e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const picked = gesture.up(e.button);
      end();
      if (picked) send(picked.kind, picked.x, picked.y);
    },
    true,
  );
  // A right click on its own, with ⌥ still held after the left came up early, cancels too.
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (e.button !== 2 || !gesture.active) return;
      e.preventDefault();
      e.stopPropagation();
      swallowMenu = true;
      cancel();
    },
    true,
  );
  window.addEventListener('contextmenu', (e) => {
    if (!swallowMenu) return;
    swallowMenu = false;
    e.preventDefault();
  });
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape' && gesture.active) cancel();
    },
    true,
  );
  window.addEventListener('keyup', (e) => {
    if (e.key !== 'Alt' || !altUsed) return;
    altUsed = false;
    e.preventDefault();
  });
  window.addEventListener('blur', cancel);
  // Esc frees the captured mouse before the page hears of it.
  document.addEventListener('pointerlockchange', cancel);
  ctx.windowOpened.add(cancel);

  // ---- Showing: a ping on your floor --------------------------------------------------------------
  function show(ping: PingEvent) {
    const look = PING_LOOK[ping.kind];
    const ours = ART[ping.kind];
    fx.add({ art: original ? look.art.map(originalImage) : ours, color: look.color, fallback: ours }, pingAnchor(ctx, parts, ping.target, ping.at), performance.now());
    ctx.sound.ping(ping.kind, volume(), original ? originalSound(look.sound) : undefined);
  }
  store.on('ping', () => {
    const last = store.pings.at(-1);
    if (last) show(last.ping);
  });
  // Another floor: this one's pings stay here.
  store.on('floor', () => fx.clear());
  ctx.ticks.add('hud', () => fx.update(ctx.camera, ctx.canvas.clientWidth, ctx.canvas.clientHeight, performance.now()));

  registerPersonalSetting(() => pingSetting({ preview: () => ctx.sound.ping('push', volume(), original ? originalSound(PING_LOOK.push.sound) : undefined), useOriginal }), 'sound');

  return { fx, gesture };
}

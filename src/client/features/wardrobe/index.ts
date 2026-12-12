// The lobby's dressing corner (更衣室): the corner itself is a fixture of the floor (world.ts), shown only where
// it stands (shared/wardrobe-room.ts: the lobby, while no long table is set out there). Walk up to the
// fitting booth or face its mirror, and E takes you into the booth and opens the window (ui.ts): pick
// something and the curtain is drawn, the look changes behind it, and it opens on you turning round once to
// show it off, a little bell and the swish of cloth with it. The mirror shows what it reflects only while
// you're in the booth or on the floor in front of it; everywhere else it is a plain pane of glass.
import * as THREE from 'three';
import type { Look } from '../../../shared/avatar';
import { WARDROBE_BOOTH, WARDROBE_DOORSTEP, WARDROBE_FACING, WARDROBE_MIRROR, WARDROBE_STAND, inBooth, inMirrorZone, wardrobeStands } from '../../../shared/wardrobe-room';
import type { Ctx } from '../../core/context';
import { features } from '../../core/features';
import { portraitness } from '../../player/portrait';
import { RENDER_POLICY } from '../../render-policy';
import { hintTitle, key, onE } from '../../core/hint';
import type { Parts } from '../../core/parts';
import { tr } from '../../i18n';
import { visiting } from '../../shared/visitor';
import { store } from '../../state';
import type { WearEntry } from '../../world/character/wear-catalog';
import { locked, pick, plain } from './looks';
import { TileArt } from './thumbs';
import { openWardrobeWindow, type WardrobeWindow } from './ui';

// The kinds of thing you can use that this defines (see InteractKinds in world/types.ts).
declare module '../../world/types' {
  interface InteractKinds {
    wardrobe: true;
  }
}

export interface WardrobeDeps {
  /** Walks you over to somewhere and does something there (see features/walking): into the booth. */
  walkThen: Parts['walking']['walkThen'];
  /** Puts a look on you: on your character, in this browser for next time, and to everyone else (see core/you.ts). */
  changeLook: Parts['you']['changeLook'];
}

/** How long the curtain takes to draw shut, and to open again; how long the turn to show off the look takes. */
export const CURTAIN_SECONDS = 0.4;
export const SPIN_SECONDS = 1;
/** How far E reaches looking at the mirror (first person): from across the room. */
const REACH = 3.4;
/** Nearer the booth's spot than this, you're in it already: no walking over. */
const THERE = 0.45;
/** The visitor office's server takes your look once a second at most (server/visitor/handlers.ts): a change sooner is sent again after. */
const RESEND_MS = 1100;
/** How quickly the view comes round to the shot of you in the booth while you change (third person), and back (per second). */
const PULL = 3.2;
/**
 * That shot: from the floor in front of the booth, at about head height, into it. In third person you turn
 * round in the booth to face out (see open), so the curtain closes in front of you and opens on the new look,
 * and you stand left of the window on the right of the screen. The booth is too narrow to show you and your
 * reflection side by side from behind: from there your hat or crown hides the mirror.
 */
const SHOT_AT = new THREE.Vector3(WARDROBE_STAND[0] + 2.7, 1.8, WARDROBE_STAND[1] + 0.25);
const SHOT_LOOK = new THREE.Vector3(WARDROBE_STAND[0] + 0.05, 1.3, WARDROBE_STAND[1] - 0.35);
/** In a portrait window the window is a strip along the bottom (ui.css): the shot looks this much lower (m), so you're above it. */
const PORTRAIT_DROP = 0.9;

/** The curtain and the turn: drawing shut on a look to put on, or opening on it with you turning round. */
type Show = { phase: 'shutting'; t: number; next: Look } | { phase: 'opening'; t: number } | null;

export function installWardrobe(ctx: Ctx, deps: WardrobeDeps) {
  const room = ctx.office.wardrobe;
  const { curtain, mirror } = room;
  const booth = { x: WARDROBE_BOOTH.frontX, y: 1.5, z: (WARDROBE_BOOTH.panelZ + WARDROBE_BOOTH.maxZ) / 2 };

  /** Whether the corner stands where you are: the lobby, while no long table is set out there. */
  const here = () => ctx.inOffice() && !ctx.upTop() && wardrobeStands(store.floorPlan.table ?? store.floorPlan.wing, store.floor);

  let mounted = false;
  function mount(on: boolean) {
    if (on === mounted) return;
    mounted = on;
    const colliders = ctx.office.colliders;
    room.group.visible = on;
    room.interactable.off = !on;
    if (on) colliders.push(...room.colliders);
    else {
      for (const c of room.colliders) {
        const i = colliders.indexOf(c);
        if (i >= 0) colliders.splice(i, 1);
      }
      dialog?.close();
    }
  }

  /** Whether you're the one the office crowns, who alone wears the robes. */
  const crowned = () => !!features.king && store.profile.name.trim() === features.king;

  let dialog: WardrobeWindow | null = null;
  let show: Show = null;
  /** Seconds into the turn to show a new look off, or -1. */
  let spin = -1;
  let sentAt = 0;
  let resend: ReturnType<typeof setTimeout> | undefined;

  /** Puts `look` on you, and in the visitor office makes sure the last of a quick run of changes gets through. */
  function wear(look: Look) {
    deps.changeLook(look);
    const now = performance.now();
    if (visiting() && now - sentAt < RESEND_MS) {
      clearTimeout(resend);
      resend = setTimeout(() => {
        const p = store.profile;
        ctx.net.send({ t: 'profile', name: p.name, color: p.color, look: p.look });
      }, RESEND_MS);
    }
    sentAt = now;
    dialog?.refresh();
  }

  /** Changes into `next` behind the curtain: drawn shut, the look put on, and opened on you turning round. */
  function change(next: Look) {
    // Already shutting: it's this look that goes on when it's shut.
    if (show?.phase === 'shutting') return void (show.next = next);
    show = { phase: 'shutting', t: curtain.shut * CURTAIN_SECONDS, next };
    ctx.sound.curtain(booth, CURTAIN_SECONDS * (1 - curtain.shut));
  }

  function pickItem(item: WearEntry) {
    change(pick(store.profile.look, item, crowned()));
  }

  /** The tiles' pictures, drawn the first time the window shows them and kept. */
  let art: TileArt | null = null;

  function open() {
    if (dialog || !here()) return;
    // In third person, round to face out of the booth, toward the shot and anyone going by (first person looks in the mirror).
    if (ctx.player.view === 'third' && inBooth(ctx.player.pos.x, ctx.player.pos.z)) ctx.player.facing = WARDROBE_FACING + Math.PI;
    ctx.activities.stopAll('start');
    const pictures = (art ??= new TileArt(ctx.renderer));
    dialog = openWardrobeWindow({
      look: () => store.profile.look,
      king: crowned,
      // The capsule machine's prizes it hasn't given are locked; in an office without the machine, nothing is.
      locked: (item) => locked(item, store.profile.look, crowned(), store.gacha ? new Set(store.gacha.won) : null),
      picture: (item) => pictures.canvas(item, { look: store.profile.look, name: store.profile.name, color: store.profile.color, king: features.king, theme: store.theme.active }),
      pick: pickItem,
      reset: () => change(plain(store.profile.look)),
      onClose: () => {
        dialog = null;
        pictures.clear();
      },
    });
  }

  /** E: into the booth, facing the mirror, and the window. A key of yours on the way calls it off. */
  function dress() {
    if (dialog || !here()) return;
    const [x, z] = WARDROBE_STAND;
    const p = ctx.player.pos;
    if (Math.hypot(p.x - x, p.z - z) < THERE) {
      ctx.player.facing = WARDROBE_FACING;
      ctx.player.camYaw = WARDROBE_FACING - Math.PI;
      return open();
    }
    const stepIn = () => deps.walkThen({ x, z }, tr('Dressing room'), open, { x: WARDROBE_MIRROR.x, z: WARDROBE_MIRROR.z }, true);
    // From the floor, over to the doorstep and straight in from there (shared/wardrobe-room.ts).
    if (inBooth(p.x, p.z)) stepIn();
    else deps.walkThen({ x: WARDROBE_DOORSTEP[0], z: WARDROBE_DOORSTEP[1] }, tr('Dressing room'), stepIn, undefined, true);
  }

  // In third person, while the window's open, the view is the shot into the booth (SHOT_AT): first person looks in the mirror already.
  let pulled = 0;
  ctx.activities.add({ id: 'wardrobe', active: () => pulled > 0.02, stop: () => dialog?.close(), takesCamera: true });
  const aim = new THREE.Object3D();
  aim.position.copy(SHOT_AT);
  const look = new THREE.Vector3();
  const from = new THREE.Vector3();
  const fromQ = new THREE.Quaternion();
  ctx.view.add({
    update() {
      if (pulled <= 0) return;
      aim.lookAt(look.copy(SHOT_LOOK).setY(SHOT_LOOK.y - PORTRAIT_DROP * portraitness(ctx.camera.aspect)));
      // three.js points a camera down its -z, an Object3D's lookAt its +z: turn it round.
      aim.rotateY(Math.PI);
      const k = pulled * pulled * (3 - 2 * pulled);
      from.copy(ctx.camera.position);
      fromQ.copy(ctx.camera.quaternion);
      ctx.camera.position.lerpVectors(from, SHOT_AT, k);
      ctx.camera.quaternion.slerpQuaternions(fromQ, aim.quaternion, k);
    },
  });

  // A draw at the capsule machine (features/gacha) unlocks its prize here at once, for everyone in the lobby.
  store.on('gacha', () => dialog?.refresh());

  ctx.interactions.define('wardrobe', {
    reach: REACH,
    hint: () => ({ k: 'wardrobe', parts: [hintTitle(tr('Dressing room')), key('E', tr('Change outfit'))] }),
    use: onE(() => dress()),
  });

  // The corner in the lobby, the curtain, and the look going on behind it.
  ctx.ticks.add('others', ({ dt }) => {
    mount(here());
    pulled = THREE.MathUtils.clamp(pulled + (dialog && ctx.player.view === 'third' ? dt : -dt) * PULL, 0, 1);
    if (show?.phase === 'shutting') {
      show.t += dt;
      curtain.set(show.t / CURTAIN_SECONDS);
      if (show.t >= CURTAIN_SECONDS) {
        wear(show.next);
        show = { phase: 'opening', t: 0 };
        spin = 0;
        ctx.sound.curtain(booth, CURTAIN_SECONDS);
        ctx.sound.reveal(booth);
      }
    } else if (show?.phase === 'opening') {
      show.t += dt;
      curtain.set(1 - show.t / CURTAIN_SECONDS);
      if (show.t >= CURTAIN_SECONDS) show = null;
    }
    if (spin >= 0) {
      spin += dt;
      const k = Math.min(1, spin / SPIN_SECONDS);
      // One whole turn, easing in and out: you're as you were when it's done.
      ctx.me.root.rotation.y += Math.PI * 2 * (k * k * (3 - 2 * k));
      if (k >= 1) spin = -1;
    }
  });

  // The mirror, drawn just before the office is (see mirror.ts): only while you're in the booth or in front of it, and
  // looking its way. Drawing it is drawing the office over again, so at the lower graphics tiers (see render-policy.ts)
  // it's drawn every second or third frame: the high tier draws outlines, the medium one shadows but no outlines.
  const frustum = new THREE.Frustum();
  const viewing = new THREE.Matrix4();
  let frames = 0;
  ctx.ticks.add('hud', () => {
    const p = ctx.player.pos;
    const on = mounted && Math.abs(p.y) < 1 && inMirrorZone(p.x, p.z);
    mirror.show(on);
    if (!on || document.hidden) return;
    const every = RENDER_POLICY.outlines ? 1 : RENDER_POLICY.shadowSize > 0 ? 2 : 3;
    if (frames++ % every) return;
    ctx.camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(viewing.multiplyMatrices(ctx.camera.projectionMatrix, ctx.camera.matrixWorldInverse));
    if (!frustum.intersectsObject(mirror.mesh)) return;
    const firstPerson = ctx.player.view === 'first' && !ctx.activities.any('takesCamera') && !ctx.activities.any('hidesHands');
    mirror.draw(ctx.renderer, ctx.scene, ctx.camera, ctx.me.rig, firstPerson);
  });

  // Debug handle, for checking it from the console and in screenshots.
  (globalThis as unknown as Record<string, unknown>).__wardrobe = { room, here, dress, open, change, dialog: () => dialog, mirror };
}

/**
 * The lobby's photo booth (world.ts, shared/photo-booth.ts): E standing in it asks the office for a picture. Whoever
 * pressed it, everyone on the floor sees the countdown float over the booth, three, two, one, the bulbs brightening,
 * and the flash; whoever is standing in the booth sees it over the screen as well, being in the picture. When the
 * boss pressed it, the office hands the boss's page a pass with it (photo.take), and at the flash that page takes the
 * picture through the booth's camera (picture.ts) and sends it in: the office keeps it in the boss's photo folder and
 * the wall beside the booth shows it, newest first, to everyone on the floor. E at the wall opens its window.
 */
import * as THREE from 'three';
import { PHOTO_CAMERA, PHOTO_EVERY_MS, PHOTO_RUG, PHOTO_UPLOAD_PATH, boothPoint, inBooth, photoUrl } from '../../../shared/photo-booth';
import type { Ctx } from '../../core/context';
import { aside, hintTitle, key, onE } from '../../core/hint';
import type { Stage } from '../../core/scene';
import { tr, trf } from '../../i18n';
import { store } from '../../state';
import { toast } from '../../ui/dom';
import { disposeSprite, textSprite } from '../../world/toon';
import { Photographer } from './picture';
import { countdownLayer, openPhotoWall } from './ui';

// The kinds of thing you can use that this defines (see InteractKinds in world/types.ts).
declare module '../../world/types' {
  interface InteractKinds {
    photobooth: true;
    photowall: true;
  }
}

/** How long after the flash the countdown is over (ms): the flash has faded by then. */
const AFTER = 800;
/** How each count pops in over the booth (ms). */
const POP_MS = 220;
/** How fast the view goes out in front of the booth in third person, and back (a share of the way a second). */
const PULL = 3;
/** Out in front: how high the view is, how high what it looks at on the rug, and how much of the booth's width (m) it takes in, at least this far off. */
const FRONT = { y: 1.75, lookY: 1.1, across: 2.7, least: 2.8 };

interface Shot {
  /** performance.now() when this page heard of it, and how long its countdown is. */
  started: number;
  ms: number;
  /** The pass that keeps the picture: the boss's page only, for the boss's own E. */
  pass?: string;
  /** The count showing (3, 2, 1), and whether the flash has gone. */
  showing: number;
  flashed: boolean;
}

export function installPhotoBooth(ctx: Ctx, deps: { stage: Stage }) {
  const booth = ctx.office.photoBooth;
  const photographer = new Photographer(deps.stage, ctx.me);
  const screen = countdownLayer();
  const at = { x: booth.above.x, y: 1.6, z: booth.above.z };
  let shot: Shot | null = null;
  let asked = -Infinity;
  /** The pass of a picture to take once this frame is drawn. */
  let snap: string | null = null;
  /** The count floating over the booth: its sprite, its own size, and when it came up. */
  let count: { sprite: THREE.Sprite; size: THREE.Vector3; since: number } | null = null;

  /** Standing in the booth, on the floor: in the picture, where E takes one. */
  const inside = () => inBooth(ctx.player.pos.x, ctx.player.pos.z) && Math.abs(ctx.player.pos.y) < 0.5;
  const busy = () => !!shot && performance.now() - shot.started < shot.ms + AFTER;

  // In third person, standing in the booth while it counts down, the view goes out in front of it, past the camera, so
  // you see yourself and whoever's in with you as the picture will (behind you there's only the curtain). First person
  // looks at the camera already. Whatever you start doing next, or stepping out, brings it back.
  let pulled = 0;
  let posing = false;
  ctx.activities.add({ id: 'photobooth', active: () => pulled > 0.02, stop: () => void (posing = false), takesCamera: true });
  const aim = new THREE.Object3D();
  const front = new THREE.Vector3();
  const look = new THREE.Vector3(PHOTO_RUG.at[0], FRONT.lookY, PHOTO_RUG.at[1]);
  const from = new THREE.Vector3();
  const fromQ = new THREE.Quaternion();
  ctx.view.add({
    update() {
      if (pulled <= 0) return;
      // Far enough off that the booth's width fits across the view, however narrow the window.
      const half = Math.tan(THREE.MathUtils.degToRad(ctx.camera.fov / 2)) * ctx.camera.aspect;
      const off = Math.max(FRONT.least, FRONT.across / 2 / half);
      const [x, z] = boothPoint(0, off - 0.2);
      aim.position.copy(front.set(x, FRONT.y, z));
      aim.lookAt(look);
      // three.js points a camera down its -z, an Object3D's lookAt its +z: turn it round.
      aim.rotateY(Math.PI);
      const k = pulled * pulled * (3 - 2 * pulled);
      from.copy(ctx.camera.position);
      fromQ.copy(ctx.camera.quaternion);
      ctx.camera.position.lerpVectors(from, front, k);
      ctx.camera.quaternion.slerpQuaternions(fromQ, aim.quaternion, k);
    },
  });
  ctx.ticks.add('others', ({ dt }) => {
    if (posing && !inside()) posing = false;
    pulled = THREE.MathUtils.clamp(pulled + (posing && busy() && ctx.player.view === 'third' ? dt : -dt) * PULL, 0, 1);
  });

  /** E in the booth: ask the office. Nothing while a countdown is on, or from outside the booth. */
  function shoot() {
    const now = performance.now();
    if (!booth.shown || !inside() || busy() || now - asked < PHOTO_EVERY_MS) return;
    asked = now;
    ctx.net.send({ t: 'photo.shoot' });
  }

  ctx.interactions.define('photobooth', {
    reach: 3,
    hint: () => {
      const title = hintTitle(tr('Photo booth'));
      if (busy()) return { k: 'busy', parts: [title, aside(tr('counting down'))] };
      return inside() ? { k: 'in', parts: [title, key('E', tr('Take a photo'))] } : { k: 'out', parts: [title] };
    },
    use: onE(() => shoot()),
  });
  ctx.interactions.define('photowall', {
    reach: 3,
    hint: () => (store.photos.length ? { k: 'wall', parts: [hintTitle(tr('Photo wall')), key('E', tr('Look'))] } : { k: 'empty', parts: [hintTitle(tr('Photo wall'))] }),
    use: onE(() => {
      if (store.photos.length) openPhotoWall(store.photos);
    }),
  });

  function clearCount() {
    if (!count) return;
    count.sprite.removeFromParent();
    disposeSprite(count.sprite);
    count = null;
  }
  /** Over: the bulbs as they were, nothing floating, nothing over the screen. */
  function stop() {
    shot = null;
    snap = null;
    posing = false;
    clearCount();
    screen.clear();
    booth.setCount(0);
  }
  ctx.messages.on('welcome', stop);
  ctx.messages.on('floor.enter', stop);
  ctx.messages.on('photo.countdown', (msg) => {
    if (!booth.shown) return;
    stop();
    shot = { started: performance.now(), ms: msg.ms, showing: 0, flashed: false };
    if (!inside()) return;
    posing = true;
    // In the picture: in third person you turn to the camera (in first you look where you like).
    if (ctx.player.view === 'third') ctx.player.facing = Math.atan2(PHOTO_CAMERA.at[0] - ctx.player.pos.x, PHOTO_CAMERA.at[2] - ctx.player.pos.z);
  });
  ctx.messages.on('photo.take', (msg) => {
    if (shot && !shot.flashed) shot.pass = msg.shot;
  });

  ctx.ticks.add('world', () => {
    if (!shot) return;
    const ms = performance.now() - shot.started;
    const n = Math.ceil((shot.ms - ms) / 1000);
    if (n > 0 && n !== shot.showing) {
      shot.showing = n;
      booth.setCount(n);
      ctx.sound.photoBeep(at);
      clearCount();
      // A small sign over the booth's own sign, as the dice table's throw floats over the table.
      const sprite = textSprite(String(n), { bg: 'sign', size: 64 });
      // A number over the booth, not someone's label: the label layout (features/ambient-labels) leaves it as big as it is.
      sprite.userData.text = undefined;
      count = { sprite, size: sprite.scale.clone(), since: performance.now() };
      booth.group.add(sprite);
      if (inside()) screen.count(n);
    } else if (n > 0 && !inside()) screen.clear();
    if (n <= 0 && !shot.flashed) {
      shot.flashed = true;
      clearCount();
      booth.setCount(0);
      booth.flash();
      ctx.sound.shutter(at);
      if (inside()) screen.flash();
      else screen.clear();
      if (shot.pass) snap = shot.pass;
    }
    if (count) {
      // Each count pops up a little over the booth and settles.
      const k = Math.min(1, (performance.now() - count.since) / POP_MS);
      count.sprite.position.copy(booth.above).setY(booth.above.y + 0.12 * Math.sin(k * Math.PI));
      count.sprite.scale.copy(count.size).multiplyScalar(0.7 + 0.3 * k);
      count.sprite.material.opacity = k;
    }
    if (ms > shot.ms + AFTER) stop();
  });

  // The picture, once this frame is drawn: the office as it is at the flash.
  ctx.ticks.add('render', () => {
    if (!snap) return;
    const pass = snap;
    snap = null;
    void keep(pass);
  });

  /** Takes the picture and hands it in with `pass`: the office keeps it, and the wall shows it. */
  async function keep(pass: string) {
    let png: Blob;
    try {
      png = await photographer.take(() => booth.hideSheet());
    } catch (err) {
      console.error(err);
      toast(tr("The photo wasn't saved"), 'error');
      return;
    }
    try {
      const res = await fetch(PHOTO_UPLOAD_PATH, { method: 'POST', headers: { 'content-type': 'image/png', 'x-photo-shot': pass }, body: png });
      const body = (await res.json().catch(() => ({}))) as { photo?: { id: string }; saved?: string };
      if (!res.ok || !body.photo) throw new Error(`hand-in ${res.status}`);
      // The wall needn't fetch back what this page just took.
      if (!images.has(body.photo.id) || images.get(body.photo.id) === 'loading') {
        images.set(body.photo.id, await createImageBitmap(png));
        showWall();
      }
      toast(trf('Saved {0}', body.saved ?? ''));
    } catch (err) {
      console.error(err);
      toast(tr("The photo wasn't saved"), 'error');
    }
  }

  // ---- The wall ------------------------------------------------------------------------------------
  /** Each photo on the wall, by id: its picture, or that it's on its way or didn't come. */
  const images = new Map<string, ImageBitmap | 'loading' | 'missing'>();
  function showWall() {
    booth.photos.show(store.photos.map((p) => {
      const it = images.get(p.id);
      return it instanceof ImageBitmap ? it : null;
    }));
  }
  async function load(id: string) {
    images.set(id, 'loading');
    let picture: ImageBitmap | 'missing' = 'missing';
    try {
      const res = await fetch(photoUrl(id));
      if (res.ok) picture = await createImageBitmap(await res.blob());
    } catch {
      // gone from the wall since, or the office is away: an empty frame
    }
    if (images.get(id) !== 'loading') {
      if (picture instanceof ImageBitmap) picture.close();
      return;
    }
    images.set(id, picture);
    showWall();
  }
  function onPhotos() {
    const wanted = new Set(store.photos.map((p) => p.id));
    for (const [id, it] of images) {
      if (wanted.has(id)) continue;
      if (it instanceof ImageBitmap) it.close();
      images.delete(id);
    }
    for (const id of wanted) if (!images.has(id)) void load(id);
    showWall();
  }
  store.on('photos', onPhotos);
  onPhotos();
}

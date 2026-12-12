// The counselor in the lobby, loaded only when she's on (see index.ts): she sits in her corner with her
// name over her head; walk up and E takes you to the armchair facing her and opens the dialog box
// (dialog.ts), and the view pulls in on the two of you while you talk. Closing it gets you up again. What you say goes to her herdr pane, and what she says comes back from her transcript
// (server/counselor), so the pane in herdr holds the same conversation.
import * as THREE from 'three';
import { COUNSELOR_PATH, type CounselorError, type CounselorSaid, type CounselorSent } from '../../../shared/counselor';
import { COUNSELOR_SEAT } from '../../../shared/counselor-place';
import type { Ctx } from '../../core/context';
import { visiting } from '../../shared/visitor';
import { features } from '../../core/features';
import { aside, hintTitle, key, onE } from '../../core/hint';
import { tr } from '../../i18n';
import { loadProfile, store } from '../../state';
import { textSprite } from '../../world/toon';
import type { Interactable } from '../../world/types';
import { openCounselorDialog, type CounselorDialog } from './dialog';
import type { CounselorDeps } from './index';
import { buildCounselor, type CounselorMode } from './model';
import { COUNSELOR_PLACE, placeCounselor } from './place';

/** Her face on the dialog box, rendered from her model. */
const PORTRAIT = new URL('./portrait.png', import.meta.url).href;

declare module '../../world/types' {
  interface InteractKinds {
    counselor: true;
  }
}

/** How near the middle of her two chairs E works, standing there in third person (m). */
const NEAR = 2.6;
/** How quickly the view pulls in on the two of you, and lets go again (per second). */
const PULL = 3.2;

const PROBLEM: Record<CounselorError, string> = {
  refused: 'Counselor unavailable', empty: 'Counselor not sent', long: 'Counselor message too long', unavailable: 'Counselor unavailable',
  away: 'Counselor away', busy: 'Counselor busy', failed: 'Counselor not sent',
};

export function startCounselor(ctx: Ctx, deps: CounselorDeps) {
  const name = features.counselorName || tr('Counselor');
  const rig = buildCounselor();
  // Her chair, side table, plant and rug round her, with what you bump into there.
  const corner = placeCounselor(rig.root);
  const root = corner.group;
  let failed = false;
  void rig.ready.then((ok) => {
    failed = !ok;
    ctx.hint.invalidate();
  });
  const tag = textSprite(name, { bg: 'surface', size: 40 });
  tag.center.set(0.5, 0);
  const tagSize = tag.scale.clone();
  ctx.scene.add(tag);

  const [midX, midZ] = COUNSELOR_PLACE.middle;
  // Standing anywhere round the two chairs (third person), or looking at her corner from where you'd stand (first).
  const it: Interactable = { kind: 'counselor', x: midX, z: midZ, radius: NEAR };
  const pick = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.5, 0.9), new THREE.MeshBasicMaterial({ visible: false }));
  pick.position.y = 0.75;
  pick.userData.interact = it;
  root.add(pick);
  root.userData.interact = it;
  const here = () => ctx.inOffice() && !ctx.upTop() && store.floor === COUNSELOR_PLACE.floor;
  ctx.usables.add({ usable: () => (mounted && !visiting() ? [it] : []), pickable: () => root });

  /**
   * The office's own potted plants on the floor round her corner (world/office-props): hers stands in for
   * them while she's there, so they're put away, and out of the way, and back when she goes.
   */
  function theirPlants() {
    const props = ctx.scene.getObjectByName('office-props')?.children ?? [];
    const plants = props.filter((o) => /plant/i.test(o.name) && o.position.y === 0 && Math.hypot(o.position.x - midX, o.position.z - midZ) < NEAR);
    const boxes = ctx.office.colliders.filter((c) => plants.some((o) => Math.hypot((c.minX + c.maxX) / 2 - o.position.x, (c.minZ + c.maxZ) / 2 - o.position.z) < 0.2));
    return { plants, boxes };
  }
  let putAway: ReturnType<typeof theirPlants> | null = null;

  /** In the scene, and in the way, only while you're in the lobby (the walking grid follows the floor's shape, see core/worlds.ts). */
  let mounted = false;
  function mount(on: boolean) {
    if (on === mounted) return;
    mounted = on;
    const colliders = ctx.office.colliders;
    const drop = (list: typeof colliders) => {
      for (const c of list) {
        const i = colliders.indexOf(c);
        if (i >= 0) colliders.splice(i, 1);
      }
    };
    if (on) {
      ctx.scene.add(root);
      colliders.push(...corner.colliders);
      putAway = theirPlants();
      for (const o of putAway.plants) o.visible = false;
      drop(putAway.boxes);
    } else {
      root.removeFromParent();
      drop(corner.colliders);
      for (const o of putAway?.plants ?? []) o.visible = true;
      colliders.push(...(putAway?.boxes ?? []));
      putAway = null;
    }
  }

  let dialog: CounselorDialog | null = null;
  let mode: CounselorMode = 'idle';
  /** How far the view has pulled in, 0 to 1. */
  let pulled = 0;
  /** What the dialog last showed (CounselorSaid.key), and the request waiting for something newer. */
  let seen: string | undefined;
  let waiting: AbortController | null = null;

  ctx.interactions.define('counselor', {
    reach: COUNSELOR_PLACE.reach,
    hint: () => ({ k: `counselor|${name}|${failed}`, parts: [hintTitle(name), failed ? aside(tr('Counselor model missing')) : '', key('E', tr('Chat'))] }),
    use: onE(() => sitDown()),
  });

  function show(s: CounselorSaid) {
    if (!dialog || !s.ok) return;
    seen = s.key;
    dialog.asked(s.asked ?? '');
    dialog.thinking(!!s.thinking);
    if (!s.thinking) dialog.say(s.text ?? '');
    mode = s.thinking ? 'thinking' : 'talking';
  }

  /** Follows what she says while the dialog is open: one request at a time, each held open until there's something new. */
  async function follow() {
    while (dialog && !dialog.closed) {
      waiting = new AbortController();
      try {
        const q = seen === undefined ? '' : `?after=${encodeURIComponent(seen)}`;
        const res = await fetch(COUNSELOR_PATH.said + q, { cache: 'no-store', signal: waiting.signal });
        const s = (await res.json().catch(() => ({ ok: false, error: 'failed' }))) as CounselorSaid;
        if (!dialog || dialog.closed) return;
        if (s.ok) show(s);
        else {
          dialog.problem(tr(PROBLEM[s.error ?? 'failed']));
          await new Promise((r) => setTimeout(r, 3000));
        }
      } catch {
        if (!dialog || dialog.closed) return;
        await new Promise((r) => setTimeout(r, 3000));
      }
    }
  }

  async function send(text: string): Promise<boolean> {
    try {
      const res = await fetch(COUNSELOR_PATH.say, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
      const r = (await res.json().catch(() => ({ ok: false, error: 'failed' }))) as CounselorSent;
      if (r.ok && res.ok) {
        mode = 'thinking';
        return true;
      }
      dialog?.problem(tr(PROBLEM[r.error ?? 'failed']));
    } catch {
      dialog?.problem(tr(PROBLEM.failed));
    }
    return false;
  }

  /** E: over to the armchair facing her, into it, and then the dialog box. A key of yours on the way calls it off. */
  function sitDown() {
    if (visiting() || dialog || !here()) return;
    const [x, z] = COUNSELOR_PLACE.stand;
    deps.walkThen({ x, z }, name, open, { x: COUNSELOR_PLACE.x, z: COUNSELOR_PLACE.z }, true);
  }

  /** Sitting there while you talk: the office's own sitting down, on a seat only this page knows (nobody else is told). */
  function seated() {
    return ctx.player.seat?.key === COUNSELOR_SEAT.key;
  }

  function open() {
    if (visiting() || dialog || !here()) return;
    ctx.activities.stopAll('start');
    ctx.player.sit(COUNSELOR_SEAT);
    ctx.me.sit(COUNSELOR_SEAT.hips);
    // Facing her: in first person the view follows where you face.
    ctx.player.camYaw = COUNSELOR_SEAT.rotY - Math.PI;
    mode = 'talking';
    seen = undefined;
    dialog = openCounselorDialog({
      name,
      portrait: PORTRAIT,
      me: loadProfile()?.name || features.king,
      send,
      onClose() {
        dialog = null;
        waiting?.abort();
        waiting = null;
        mode = 'idle';
        if (seated()) {
          ctx.player.stand();
          ctx.me.sit(null);
        }
      },
    });
    void follow();
  }

  // While you talk, the view is the two of you from the side: her, you, and the room behind.
  ctx.activities.add({
    id: 'counselor',
    active: () => pulled > 0.02,
    stop: () => dialog?.close(),
    takesCamera: true,
    // Your first-person hands aren't in that view of the two of you.
    hidesHands: true,
  });
  const her = new THREE.Vector3();
  const you = new THREE.Vector3();
  const mid = new THREE.Vector3();
  const shotAt = new THREE.Vector3();
  const lookAt = new THREE.Vector3();
  const from = new THREE.Vector3();
  const fromQ = new THREE.Quaternion();
  const shotQ = new THREE.Quaternion();
  const aim = new THREE.Object3D();
  ctx.view.add({
    update() {
      if (pulled <= 0) return;
      const cam = ctx.camera;
      her.set(COUNSELOR_PLACE.x, 1.0, COUNSELOR_PLACE.z);
      you.set(ctx.player.pos.x, 1.0, ctx.player.pos.z);
      mid.addVectors(her, you).multiplyScalar(0.5);
      // From the room's side of the line between you (her corner's back is to the windows) and well round
      // behind your shoulder, so her face is in it and the corner's other furniture isn't. Far enough back for
      // both; looking a little low keeps you both above the dialog box.
      const dx = you.x - her.x;
      const dz = you.z - her.z;
      const apart = Math.max(1.2, Math.hypot(dx, dz));
      let sx = -dz / apart;
      let sz = dx / apart;
      if (sx * -mid.x + sz * -mid.z < 0) {
        sx = -sx;
        sz = -sz;
      }
      const back = 1.6 + apart * 0.6;
      const behind = 1 + apart * 0.5;
      shotAt.set(mid.x + sx * back + (dx / apart) * behind, 1.95, mid.z + sz * back + (dz / apart) * behind);
      lookAt.set(mid.x - (dx / apart) * 0.2, 0.55, mid.z - (dz / apart) * 0.2);
      aim.position.copy(shotAt);
      aim.lookAt(lookAt);
      // three.js points a camera down its -z, an Object3D's lookAt its +z: turn it round.
      aim.rotateY(Math.PI);
      shotQ.copy(aim.quaternion);
      from.copy(cam.position);
      fromQ.copy(cam.quaternion);
      const k = pulled * pulled * (3 - 2 * pulled);
      cam.position.lerpVectors(from, shotAt, k);
      cam.quaternion.slerpQuaternions(fromQ, shotQ, k);
    },
  });

  const head = new THREE.Vector3();
  const yours = new THREE.Vector3();
  ctx.ticks.add('others', ({ dt }) => {
    mount(here());
    tag.visible = mounted;
    pulled = THREE.MathUtils.clamp(pulled + (dialog ? dt : -dt) * PULL, 0, 1);
    if (!mounted) return;
    yours.set(ctx.player.pos.x, ctx.player.pos.y + 1.1, ctx.player.pos.z);
    rig.update(dt, dialog ? mode : 'idle', yours);
    rig.head.getWorldPosition(head);
    tag.position.set(head.x, head.y + 0.62, head.z);
    // About the same size on the screen near or far, like the workers' names, and out of the way while you talk.
    tag.scale.copy(tagSize).multiplyScalar(THREE.MathUtils.clamp(ctx.camera.position.distanceTo(head) * 0.075, 0.18, 0.8));
    tag.visible = pulled === 0;
  });
  tag.visible = false;

  // Debug handle, for checking her from the console and in screenshots.
  (window as unknown as Record<string, unknown>).__counselor = { rig, open, sitDown, place: COUNSELOR_PLACE, dialog: () => dialog };
}

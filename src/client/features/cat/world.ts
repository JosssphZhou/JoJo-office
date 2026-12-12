import { petName } from '../../i18n/pets';
import { tr, trf } from '../../i18n';
import * as THREE from 'three';
import { catAt, catLegSeconds, type CatAct, type CatState } from '../../../shared/cat';
import { loadModel } from '../../world/models';
import { disposeSprite, textSprite } from '../../world/toon';
import type { Interactable } from '../../world/types';
import { CAT, clipName, type Look } from './breeds';

export interface CatSounds {
  /** A small, sweet meow from where the cat is. */
  meow(x: number, z: number): void;
}

/** Seconds it takes to go from one clip to the next. */
const FADE = 0.35;
/** How open its eyes are in each look (1 wide open, 0 shut). */
const EYES: Record<Look, number> = { stand: 1, sleep: 0, sit: 1, groom: 0.3, stretch: 0.45, purr: 0.18, sniff: 1, walk: 1, jump: 1 };
/** How high over the top of its head its bubbles start (it has no name tag: it is known on sight). */
const TAG_OVER = 0.3;
const BUBBLE_OVER = 0.26;

/** The model's moving parts, once it has loaded. */
interface Rig {
  model: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  /** Each clip's action and how much of the pose is its: they fade in and out over FADE, adding up to 1. */
  clips: Map<string, { action: THREE.AnimationAction; w: number; length: number }>;
  eyes: { bone: THREE.Object3D; rest: THREE.Vector3 }[];
  head: THREE.Object3D;
}

/** The look's clip, among the model's (CAT.clips): by the last part of its name. */
const clipFor = (look: Look) => CAT.clips[look];

/**
 * The office cat, as everyone on the floor sees it: a silver tabby that walks where the server says (see
 * shared/cat.ts), leaps up onto desks, windowsills and the couch, sleeps there, sits, washes, stretches, and
 * purrs when it's petted. Forward is +z. Which model it is, and its clips, are CAT's (breeds.ts); it loads the
 * first time a floor has one, and the blinking is done here.
 */
export class Cat {
  readonly root = new THREE.Group();
  readonly interactable: Interactable = { kind: 'cat', x: 0, z: 0, y: 0, radius: 1.3 };
  private rig: Rig | null = null;
  /** Settles once the model is on, or couldn't be loaded. Never rejects. */
  readonly ready: Promise<boolean>;
  private pick: THREE.Mesh;
  private state: CatState | null = null;
  /** performance.now() when the current leg began. */
  private start = 0;
  private arriveAt = 0;
  private tagY = 0.8;
  private bubble: { sprite: THREE.Sprite; kind: string; until: number } | null = null;
  private placed = false;
  private t = 0;
  private eyes = 1;
  private blinkIn = 2.5;
  private blinkT = 9;

  constructor(private sounds: CatSounds) {
    this.root.visible = false;
    this.root.userData.interact = this.interactable;
    // What the mouse picks it by: an invisible box round the cat, which rays still hit.
    this.pick = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.5, 1.0), new THREE.MeshBasicMaterial({ visible: false }));
    this.pick.position.set(0, 0.25, -0.05);
    this.pick.userData.interact = this.interactable;
    this.root.add(this.pick);
    this.ready = loadModel(CAT.model)
      .then((m) => {
        this.attach(m.scene, m.clips);
        return true;
      })
      .catch((err: unknown) => {
        console.error("The office cat's model didn't load", err);
        return false;
      });
  }

  /** Nothing to pet in a building without floors. */
  get interactables(): Interactable[] {
    return this.state ? [this.interactable] : [];
  }

  get name(): string {
    return petName(this.state?.name ?? '');
  }

  /** Paints the loaded model and puts it on. */
  private attach(model: THREE.Object3D, clips: THREE.AnimationClip[]) {
    CAT.paint(model);
    model.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      m.receiveShadow = true;
      // Culled by bounds worked out standing, it would vanish lying down at the edge of the screen.
      m.frustumCulled = false;
      // Picked by its box instead.
      m.raycast = () => {};
    });
    const part = (name: string) => {
      const o = model.getObjectByName(name);
      if (!o) throw new Error(`${CAT.model}.glb has no ${name}`);
      return o;
    };
    const mixer = new THREE.AnimationMixer(model);
    this.rig = {
      model,
      mixer,
      clips: new Map(clips.map((c) => [clipName(c.name), { action: mixer.clipAction(c), w: 0, length: c.duration }])),
      eyes: CAT.eyes.map((n) => {
        const bone = part(n);
        return { bone, rest: bone.scale.clone() };
      }),
      head: part(CAT.head),
    };
    this.root.add(model);
  }

  /** A new leg of its day from the server; `start` is when it began, on performance.now()'s clock. */
  sync(state: CatState | null, start: number) {
    this.state = state;
    this.start = start;
    this.root.visible = !!state;
    if (!state) {
      this.placed = false;
      return;
    }
    this.arriveAt = start + catLegSeconds(state) * 1000;
    // Just petted (not a pat from before this page loaded).
    if (state.act === 'purr' && state.petBy && performance.now() - start < 1000) {
      const p = catAt(state, 0);
      this.sounds.meow(p.x, p.z);
      this.say('purr', '💗', 2.4);
    }
  }

  /** What it's up to, for the hint bar: "趴在小明的键盘旁睡觉". */
  doing(workerName: (id: string) => string | undefined): string {
    const s = this.state;
    if (!s) return '';
    const moving = performance.now() < this.arriveAt;
    const up = s.toY > 0.05;
    if (moving) return s.toY > s.fromY ? tr("Jumping up") : s.toY < s.fromY ? tr("Jumping down") : tr("Wandering");
    switch (s.act) {
      case 'sleep':
        return s.workerId ? trf("Sleeping beside {0}’s keyboard", workerName(s.workerId) ?? tr("someone")) : up ? tr("Sleeping up high") : tr("Curled up asleep");
      case 'purr':
        return s.petBy ? trf("Purring as {0} pets me", s.petBy) : tr("Purring");
      case 'groom':
        return tr("Grooming");
      case 'stretch':
        return tr("Stretching");
      case 'sit':
        return up ? tr("Watching from up high") : tr("Watching");
      default:
        return tr("Sniffing around");
    }
  }

  update(dt: number) {
    const s = this.state;
    if (!s) return;
    this.t += dt;
    const now = performance.now();
    const at = catAt(s, (now - this.start) / 1000);
    const pos = this.root.position;
    const jump = !this.placed || Math.hypot(pos.x - at.x, pos.z - at.z) > 3;
    if (jump) {
      pos.set(at.x, at.y, at.z);
      this.root.rotation.y = at.heading;
      this.placed = true;
    } else {
      const k = 1 - Math.exp(-dt * 12);
      pos.x += (at.x - pos.x) * k;
      pos.z += (at.z - pos.z) * k;
      pos.y += (at.y - pos.y) * (1 - Math.exp(-dt * 16));
      let turn = at.heading - this.root.rotation.y;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      this.root.rotation.y += turn * (1 - Math.exp(-dt * 8));
    }
    this.interactable.x = pos.x;
    this.interactable.z = pos.z;
    this.interactable.y = pos.y > 0.3 ? pos.y : undefined;

    const look: Look = at.jump ? 'jump' : at.walking ? 'walk' : s.act;
    this.animate(dt, look, at.walking ? s.speed : 0, at.jump ? at.jump.k : 0, jump);
  }

  /** Fades toward the clip for what it's doing (or straight to it with `snap`), blinks, and keeps its bubbles over its head. */
  private animate(dt: number, look: Look, speed: number, jumpAt: number, snap: boolean) {
    const rig = this.rig;
    this.eyes += (EYES[look] - this.eyes) * (snap ? 1 : 1 - Math.exp(-dt * 6));
    if (rig) {
      const want = rig.clips.has(clipFor(look)) ? clipFor(look) : clipFor('stand');
      const step = snap ? 1 : dt / (look === 'jump' ? 0.12 : FADE);
      let total = 0;
      for (const [name, c] of rig.clips) {
        const w = THREE.MathUtils.clamp(name === want ? c.w + step : c.w - step, 0, 1);
        if (w > 0 && c.w === 0) c.action.reset().play();
        else if (w === 0 && c.w > 0) c.action.stop();
        c.w = w;
        total += w;
      }
      // Weights short of 1 would blend in the model's rest pose, so a fade cut short by another shares out 1.
      if (total > 0) for (const c of rig.clips.values()) if (c.w > 0) c.action.setEffectiveWeight(c.w / total);
      const clip = rig.clips.get(want);
      if (clip) {
        // Its legs keep up with how fast it's going.
        if (look === 'walk') clip.action.timeScale = speed / CAT.stride;
        // A jump is played by hand, to the same moment as the arc through the air.
        else if (look === 'jump') {
          clip.action.timeScale = 0;
          clip.action.time = jumpAt * clip.length;
        } else clip.action.timeScale = 1;
      }
      rig.mixer.update(dt);
      // The clips hold the eyes still, and the mixer only writes what changed since the last frame, so they're
      // set from rest every frame. A blink now and then.
      this.blinkIn -= dt;
      if (this.blinkIn <= 0) {
        this.blinkIn = 2 + Math.random() * 4;
        this.blinkT = 0;
      }
      this.blinkT += dt;
      // Sleep and purr clips retract the open eyes and expose a fine closed-eye arc.
      // Do not squash those hidden lenses or interfere during their crossfade.
      const closing = (rig.clips.get(clipFor('sleep'))?.w ?? 0) > 0 || (rig.clips.get(clipFor('purr'))?.w ?? 0) > 0;
      const blinking = this.blinkT < 0.16 && this.eyes > 0.5;
      const blink = closing ? 1 : blinking ? 0.12 : this.eyes;
      for (const e of rig.eyes) e.bone.scale.copy(e.rest).setY(e.rest.y * Math.max(0.07, blink));
      // Eyes painted on close under their lids instead, as far as the look has them.
      CAT.lids?.(blinking ? 0.12 : this.eyes);
      // Its bubbles float over its head, wherever the head is.
      const v = new THREE.Vector3();
      rig.head.getWorldPosition(v);
      this.root.worldToLocal(v);
      this.tagY += (v.y + TAG_OVER - this.tagY) * (snap ? 1 : 1 - Math.exp(-dt * 8));
    }

    // Its bubbles (a purr's heart, what it thinks) float up and go; asleep, it shows by lying curled up.
    if (this.bubble) {
      const b = this.bubble;
      if ((b.kind === 'sleep' && look !== 'sleep') || this.t > b.until) this.hush();
      else {
        const rise = b.kind === 'purr' ? (1 - (b.until - this.t) / 2.4) * 0.3 : Math.sin(this.t * 1.6) * 0.03;
        b.sprite.position.y = this.tagY + BUBBLE_OVER + rise;
      }
    }
  }


  /** A bubble over its head for a moment: 💤, 💗. */
  say(kind: string, text: string, seconds: number) {
    if (this.bubble?.kind === kind && this.bubble.sprite.userData.text === text) {
      this.bubble.until = this.t + seconds;
      return;
    }
    this.hush();
    const sprite = textSprite(text, { bg: '#ffffff', size: 34, emoji: 'keep' });
    sprite.userData.text = text;
    this.root.add(sprite);
    this.bubble = { sprite, kind, until: this.t + seconds };
  }

  private hush() {
    if (!this.bubble) return;
    this.root.remove(this.bubble.sprite);
    disposeSprite(this.bubble.sprite);
    this.bubble = null;
  }
}

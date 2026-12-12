// The bubbles over the dog's head (world.ts): a woof, ❤️ or 💤 for a moment, and what it's thinking
// (features/petmood) for a while. Only the newest shows, centered over its head; a thought under a brief one
// comes back when that goes. While someone's talking with it (features/buli-chat), their talk bubble is the only
// one over its head: these fade out till it's gone, and come back if they still have time left.
import * as THREE from 'three';
import { disposeSprite, textSprite } from '../../world/toon';

/** How high over its posed head the bubbles' bottoms sit, and the talk bubble's tail (m). */
const OVER = 0.14;
/** Seconds a bubble takes to fade out for the talk bubble, and back in once that's gone. */
const FADE = 0.25;

/** A bubble: what's in it, till when, and how far faded in. */
interface Said {
  sprite: THREE.Sprite;
  kind: string;
  until: number;
  shown: number;
}

export class HeadBubbles {
  /** The newest last: at most a thought (`mood`) and a brief one. */
  private said: Said[] = [];
  /** Where its head is over its feet (x, z on the root, eased), and how tall it is posed. */
  private over = new THREE.Vector3();
  private head = new THREE.Vector3();
  private top = 0;
  private t = 0;
  /** Someone's talking with it: theirs is the only bubble over its head. */
  talking = false;

  constructor(private root: THREE.Object3D) {}

  say(kind: string, text: string, seconds: number) {
    const same = this.said.find((b) => b.kind === kind);
    if (same?.sprite.userData.text === text) {
      same.until = this.t + seconds;
      return;
    }
    // A new thought takes the old one's place, a new brief bubble the last brief one's.
    for (const b of this.said) if ((b.kind === 'mood') === (kind === 'mood')) this.hush(b);
    const sprite = textSprite(text, { bg: kind === 'woof' ? '#ffd6e0' : '#ffffff', size: 34, emoji: 'keep' });
    sprite.userData.text = text;
    // Its bottom middle on the spot over its head, as the talk bubble's tail is.
    sprite.center.set(0.5, 0);
    this.root.add(sprite);
    this.said.push({ sprite, kind, until: this.t + seconds, shown: this.talking ? 0 : 1 });
  }

  /** Where they sit over its head, in the world. */
  at(out: THREE.Vector3): THREE.Vector3 {
    this.root.updateWorldMatrix(true, false);
    return this.root.localToWorld(out.set(this.over.x, this.top + OVER, this.over.z));
  }

  /**
   * Once a frame: `top` is how tall it is as posed, `head` its head once its model is in, `k` how far to ease
   * after it (1 to go straight there). A 💤 goes when it wakes up.
   */
  update(dt: number, k: number, top: number, head: THREE.Object3D | null, napping: boolean) {
    this.t += dt;
    this.top = top;
    if (head) {
      head.getWorldPosition(this.head);
      this.root.worldToLocal(this.head);
      this.over.x += (this.head.x - this.over.x) * k;
      this.over.z += (this.head.z - this.over.z) * k;
    }
    for (const b of [...this.said]) if ((b.kind === 'nap' && !napping) || this.t > b.until) this.hush(b);
    const front = this.said.at(-1);
    for (const b of this.said) {
      b.shown = b !== front ? 0 : THREE.MathUtils.clamp(b.shown + (this.talking ? -dt : dt) / FADE, 0, 1);
      b.sprite.material.opacity = b.shown;
      b.sprite.visible = b.shown > 0;
      const rise = b.kind === 'wag' ? (1 - (b.until - this.t) / 2.2) * 0.35 : Math.sin(this.t * 2) * 0.03;
      b.sprite.position.set(this.over.x, top + OVER + rise, this.over.z);
    }
  }

  private hush(b: Said) {
    this.said = this.said.filter((o) => o !== b);
    this.root.remove(b.sprite);
    disposeSprite(b.sprite);
  }
}

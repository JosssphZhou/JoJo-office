// The badge over someone's head while they talk: a round green tag with a speaker on it, and rings
// that spread out from it like sound. It comes up when their voice is heard and stays through the
// gaps between words, so it doesn't blink with every syllable.
import * as THREE from 'three';

/** How big the tag is, in meters. */
const SIZE = 0.3;
/** How long it stays up after the last sound (s). */
const HOLD = 0.45;
const RINGS = 2;

let tagTexture: THREE.CanvasTexture | undefined;
let ringTexture: THREE.CanvasTexture | undefined;

function painted(paint: (g: CanvasRenderingContext2D, s: number) => void): THREE.CanvasTexture {
  const s = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = s;
  paint(canvas.getContext('2d')!, s);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** A green disc with a dark edge, like the name tags, and a white speaker with two waves. */
function tag(): THREE.CanvasTexture {
  return (tagTexture ??= painted((g, s) => {
    g.beginPath();
    g.arc(s / 2, s / 2, s / 2 - 6, 0, Math.PI * 2);
    g.fillStyle = '#06d6a0';
    g.fill();
    g.lineWidth = 7;
    g.strokeStyle = '#2b2d42';
    g.stroke();
    // The speaker: its box and its cone.
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.moveTo(34, 54);
    g.lineTo(48, 54);
    g.lineTo(64, 40);
    g.lineTo(64, 88);
    g.lineTo(48, 74);
    g.lineTo(34, 74);
    g.closePath();
    g.fill();
    // Two waves coming off it.
    g.strokeStyle = '#ffffff';
    g.lineWidth = 7;
    g.lineCap = 'round';
    for (const r of [14, 27]) {
      g.beginPath();
      g.arc(68, 64, r, -Math.PI / 3.4, Math.PI / 3.4);
      g.stroke();
    }
  }));
}

function ring(): THREE.CanvasTexture {
  return (ringTexture ??= painted((g, s) => {
    g.beginPath();
    g.arc(s / 2, s / 2, s / 2 - 8, 0, Math.PI * 2);
    g.lineWidth = 9;
    g.strokeStyle = '#06d6a0';
    g.stroke();
  }));
}

function sprite(map: THREE.Texture, order: number): THREE.Sprite {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false }));
  s.renderOrder = order;
  // Sized here every frame: the overview doesn't size it too.
  s.userData.fixedScale = true;
  return s;
}

export class VoiceBadge {
  readonly group = new THREE.Group();
  private readonly tag = sprite(tag(), 12);
  private readonly rings = Array.from({ length: RINGS }, () => sprite(ring(), 11));
  private until = -1;

  /** `y` is how high over their feet it sits; `speaking` is the level a voice has to reach to be one. */
  constructor(y: number, private readonly speaking: number) {
    this.group.position.y = y;
    this.group.visible = false;
    this.group.add(...this.rings, this.tag);
  }

  /** Each frame: `level` is how loud they are right now (0 when silent), `t` the time in seconds. */
  update(level: number, t: number) {
    if (level > this.speaking) this.until = t + HOLD;
    const on = t < this.until;
    this.group.visible = on;
    if (!on) return;
    // Louder, it swells a little; the rings spread out and fade one after the other.
    this.tag.scale.setScalar(SIZE * (1 + Math.min(1, level / 0.25) * 0.2));
    this.rings.forEach((r, i) => {
      const k = (t * 1.25 + i / RINGS) % 1;
      r.scale.setScalar(SIZE * (1 + k * 1.4));
      r.material.opacity = (1 - k) * 0.75;
    });
  }
}

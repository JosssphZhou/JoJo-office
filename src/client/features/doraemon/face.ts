import * as THREE from 'three';

export type Expression = 'smile' | 'laugh' | 'eat' | 'surprise';
export interface Face {
  set(expr: Expression): void;
  blink(): void;
  look(x: number, y: number): void;
  update(dt: number): void;
}

const EXPRESSIONS = {
  smile: { width: 1, height: 1, eyes: 1 },
  laugh: { width: 1.28, height: 1.65, eyes: 0.58 },
  eat: { width: 0.65, height: 1.45, eyes: 0.79 },
  surprise: { width: 0.48, height: 1.8, eyes: 1.2 },
};
const controllers = new WeakMap<THREE.Object3D, Face>();

/** Emissive strokes sit just in front of the courier's flat display. */
export function attachFace(head: THREE.Object3D): Face {
  const existing = controllers.get(head);
  if (existing) return existing;
  const lit = new THREE.MeshBasicMaterial({ color: '#93fff0' });
  lit.userData.outlineParameters = { visible: false };
  const eyes = new THREE.Group();
  const lens = new THREE.CapsuleGeometry(0.024, 0.062, 5, 12);
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(lens, lit);
    eye.position.x = side * 0.121;
    eyes.add(eye);
  }
  eyes.position.set(0, 0.04, 0.276);
  head.add(eyes);
  const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.009, 8, 24, Math.PI), lit);
  mouth.rotation.z = Math.PI;
  mouth.position.set(0, -0.052, 0.277);
  head.add(mouth);

  let expression: Expression = 'smile';
  let blink = 0;
  let x = 0;
  let y = 0;
  const face: Face = {
    set(next) { expression = next; },
    blink() { blink = 0.15; },
    look(dx, dy) {
      x = THREE.MathUtils.clamp(dx, -1, 1) * 0.047;
      y = 0.04 + THREE.MathUtils.clamp(dy, -1, 1) * 0.026;
    },
    update(dt) {
      const pose = EXPRESSIONS[expression];
      const ease = 1 - Math.exp(-dt * 24);
      blink = Math.max(0, blink - dt);
      eyes.position.x += (x - eyes.position.x) * ease;
      eyes.position.y += (y - eyes.position.y) * ease;
      eyes.scale.y = pose.eyes * (1 - Math.sin(Math.PI * blink / 0.15) * 0.94);
      mouth.scale.x += (pose.width - mouth.scale.x) * ease;
      mouth.scale.y += (pose.height - mouth.scale.y) * ease;
    },
  };
  controllers.set(head, face);
  return face;
}

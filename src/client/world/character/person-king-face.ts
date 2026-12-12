import * as THREE from 'three';

export type KingExpression = 'smile' | 'laugh' | 'surprise' | 'think' | 'sleepy';

export interface KingFace {
  /** Laugh retains its legacy two-second reset; other expressions last until set again. */
  set(expression: KingExpression): void;
  blink(): void;
  look(x: number, y: number): void;
  update(dt: number): void;
}

const faces = new WeakMap<THREE.Object3D, KingFace>();

/** The loaded king's face, if this person's head is wearing one. No access to its wardrobe internals. */
export function kingFaceFor(head: THREE.Object3D): KingFace | undefined {
  const model = head.getObjectByName('king_face');
  return model ? faces.get(model) : undefined;
}

/**
 * GLB Round_eye_L/R: blink, surprise, sleepy shape keys (ink/glints split on load).
 * Laugh_eye_L/R retain their original shape; Mouth: laugh, surprise, flat keys.
 * Debug: window.__office.me.wardrobe.robes.face.set('surprise') after loading.
 */
export function attachKingFace(head: THREE.Object3D): KingFace {
  const eyes: { mesh: THREE.Mesh; rest: THREE.Vector3; laugh: boolean; glint: boolean }[] = [];
  const mouths: THREE.Mesh[] = [];
  head.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    if (o.morphTargetDictionary?.blink !== undefined) {
      const materials = Array.isArray(o.material) ? o.material : [o.material];
      eyes.push({ mesh: o, rest: o.position.clone(), laugh: o.name.startsWith('Laugh_eye'),
        glint: materials.every(m => m.name === 'EyeGlint__no_outline') });
    }
    if (o.name === 'Mouth') mouths.push(o);
  });
  let elapsed = .15, next = 3 + Math.random() * 3, laughing = 0;
  let expression: KingExpression = 'smile';
  let x = 0, y = 0;
  const canBlink = () => expression !== 'laugh' && expression !== 'sleepy';
  const morph = (mesh: THREE.Mesh, key: string, value: number) => {
    const index = mesh.morphTargetDictionary?.[key];
    if (index !== undefined) mesh.morphTargetInfluences![index] = value;
  };
  const pose = (closed: number) => {
    // Character-local +X is its left; a thinking gaze ignores speaker tracking.
    const dx = expression === 'think' ? .018 : x, dy = expression === 'think' ? .012 : y;
    for (const e of eyes) {
      e.mesh.visible = e.laugh === (expression === 'laugh') && !(expression === 'sleepy' && e.glint);
      morph(e.mesh, 'blink', canBlink() && e.mesh.visible ? closed : 0);
      // Blend back to the closed base eye during a blink, so enlarged eyes close fully.
      morph(e.mesh, 'surprise', expression === 'surprise' ? 1 - closed : 0);
      morph(e.mesh, 'sleepy', expression === 'sleepy' ? 1 : 0);
      e.mesh.position.copy(e.rest);
      if (!e.laugh && expression !== 'sleepy') {
        e.mesh.position.set(e.rest.x + dx, e.rest.y + dy, e.rest.z + Math.abs(dx) * .5);
      }
    }
    for (const mouth of mouths) {
      morph(mouth, 'laugh', expression === 'laugh' ? 1 : 0);
      morph(mouth, 'surprise', expression === 'surprise' ? 1 : 0);
      morph(mouth, 'flat', expression === 'think' || expression === 'sleepy' ? 1 : 0);
    }
  };
  const face: KingFace = {
    set(value) {
      expression = value;
      laughing = value === 'laugh' ? 2 : 0;
      elapsed = .15;
      pose(0);
    },
    blink() { if (canBlink()) { elapsed = 0; next = 3 + Math.random() * 3; } },
    look(dx, dy) {
      x = THREE.MathUtils.clamp(Number.isFinite(dx) ? dx : 0, -1, 1) * .012;
      y = THREE.MathUtils.clamp(Number.isFinite(dy) ? dy : 0, -1, 1) * .006;
    },
    update(dt) {
      dt = Math.max(0, Number.isFinite(dt) ? dt : 0);
      if (expression === 'laugh') {
        laughing = Math.max(0, laughing - dt);
        if (!laughing) expression = 'smile';
      }
      next -= dt;
      if (next <= 0) { if (canBlink()) elapsed = 0; next = 3 + Math.random() * 3; }
      elapsed = Math.min(.15, elapsed + dt);
      pose(elapsed < .15 ? Math.sin(Math.PI * elapsed / .15) : 0);
    },
  };
  pose(0);
  faces.set(head, face);
  return face;
}

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// The glass of the lobby's capsule machine and coin jar: a pale tint you see through, and a white glint on its
// front-left so it reads as glass from across the floor. One mesh, the glint's brightness in its vertex colors.

const TINT = { color: new THREE.Color('#e8f6ff'), alpha: 0.22 };
const GLINT = { color: new THREE.Color('#ffffff'), alpha: 0.62 };

/** `geo` with every vertex `color` at `alpha`, and nothing but its position. */
function painted(geo: THREE.BufferGeometry, { color, alpha }: { color: THREE.Color; alpha: number }) {
  const flat = geo.index ? geo.toNonIndexed() : geo;
  for (const k of Object.keys(flat.attributes)) if (k !== 'position') flat.deleteAttribute(k);
  const n = flat.attributes.position.count;
  const rgba = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) rgba.set([color.r, color.g, color.b, alpha], i * 4);
  flat.setAttribute('color', new THREE.BufferAttribute(rgba, 4));
  return flat;
}

/** Glass in the shape of `body` with a glint of the shape `glint`, lit by nothing (it's see-through), seen from both sides. */
export function glass(body: THREE.BufferGeometry, glint: THREE.BufferGeometry): THREE.Mesh {
  const geo = mergeGeometries([painted(body, TINT), painted(glint, GLINT)])!;
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  return new THREE.Mesh(geo, mat);
}

/** A glint on a ball of radius `r`: an arc up its front-left. */
export function ballGlint(r: number): THREE.BufferGeometry {
  const arc = new THREE.TorusGeometry(r * 1.01, r * 0.045, 6, 20, Math.PI * 0.32);
  arc.rotateZ(Math.PI * 0.52);
  arc.rotateY(0.75);
  return arc;
}

/** A glint on a side of a jar of radius 1 and height 1 (it's scaled to the jar's size): a strip up its front-left. */
export function sideGlint(): THREE.BufferGeometry {
  const strip = new THREE.PlaneGeometry(0.12, 0.78);
  strip.rotateY(-0.7);
  strip.translate(-Math.sin(0.7) * 1.01, 0.02, Math.cos(0.7) * 1.01);
  return strip;
}

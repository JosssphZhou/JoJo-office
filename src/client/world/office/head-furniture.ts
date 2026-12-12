// The project manager's Kenney chair and computer, CC0; models/kenney-furniture/SOURCES.md.
import * as THREE from 'three';
import { model, paintModel, palette, type ModelName } from '../models';
import { mesh, roundedBox, toon } from '../toon';
import { chair } from './seats';

const COLORS = { metal: '#aeb9bc', metalDark: '#263b43', metalMedium: '#405865', carpet: '#344e5a' };

/** A centred copy standing on the floor. Each copy owns its geometry so seat teardown is safe. */
function part(name: ModelName, scale: number): THREE.Group | null {
  const copy = model(name);
  if (!copy) return null;
  const box = new THREE.Box3().setFromObject(copy.scene);
  copy.scene.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
  copy.scene.traverse((o) => { if (o instanceof THREE.Mesh) {
    o.userData.sourceMaterial = (o.material as THREE.Material).name;
    o.geometry = o.geometry.clone();
  } });
  paintModel(copy.scene, palette(COLORS));
  const group = new THREE.Group();
  group.add(copy.scene);
  group.scale.setScalar(scale);
  return group;
}

/** A high-backed swivel chair with arms, facing the table; missing asset falls back to slate. */
export function headChair(): THREE.Group {
  const root = new THREE.Group();
  const seat = part('prop-chairDesk', 0.55 / 0.247);
  if (seat) seat.rotation.y = Math.PI;
  root.add(seat ?? chair('#344e5a'));
  return root;
}

/** The monitor's screen uses the same live terminal canvas as a laptop. */
export function headComputer(texture: THREE.Texture): { group: THREE.Group; screen: THREE.MeshBasicMaterial } {
  const group = new THREE.Group();
  const screen = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false, color: 0x000000 });
  const monitor = part('prop-computerScreen', 2.2);
  let found = false;
  if (monitor) {
    // The source's metal primitive is the inset, tilted screen. Project its UVs from source x/y,
    // so the whole canvas fills it instead of using the kit's flat-colour texture coordinates.
    monitor.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || o.userData.sourceMaterial !== 'metal') return;
      const positions = o.geometry.getAttribute('position');
      const uv = new Float32Array(positions.count * 2);
      for (let i = 0; i < positions.count; i++) {
        uv[i * 2] = (positions.getX(i) - 0.007) / (0.386 - 0.007);
        uv[i * 2 + 1] = (positions.getY(i) - 0.056) / (0.287 - 0.056);
      }
      o.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      o.material = screen;
      o.castShadow = false;
      found = true;
    });
    monitor.position.z = -0.12;
    group.add(monitor);
  }
  if (!found) {
    const shell = toon('#263b43');
    group.add(mesh(roundedBox(0.9, 0.56, 0.06, 0.03), shell, 0, 0.35, -0.15));
    group.add(mesh(new THREE.BoxGeometry(0.08, 0.18, 0.06), shell, 0, 0.1, -0.15));
    group.add(mesh(roundedBox(0.38, 0.025, 0.22, 0.02), shell, 0, 0.013, -0.1));
    group.add(mesh(new THREE.PlaneGeometry(0.84, 0.5), screen, 0, 0.35, -0.115, false));
  }
  const keyboard = part('prop-computerKeyboard', 2.2);
  if (keyboard) { keyboard.position.z = 0.26; group.add(keyboard); }
  else group.add(mesh(roundedBox(0.62, 0.04, 0.26, 0.02), toon('#405865'), 0, 0.02, 0.26));
  return { group, screen };
}

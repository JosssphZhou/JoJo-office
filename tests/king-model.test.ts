import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KING, KingOutfit } from '../src/client/world/character/person-king';
import { KING_PARTS, kingModelParts } from '../src/client/world/character/person-king-model';
import type { PersonRig } from '../src/client/world/character/rig';
import { drawsOutline, outlineNormals } from '../src/client/core/outline';
import { chair } from '../src/client/world/office/seats';
import { openModel } from './glb';

const file = new URL('../src/client/models/king-regalia.glb', import.meta.url);
const bytes = readFileSync(file);
const source = (await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '')).scene;
function rig(): PersonRig {
  const root = new THREE.Group(), body = new THREE.Group();
  root.add(body);
  const part = (x: number, y: number) => { const p = new THREE.Group(); p.position.set(x, y, 0); body.add(p); return p; };
  return { root, body, torso: part(0, .72), head: part(0, 1.32), armL: part(-.33, .9), armR: part(.33, .9), legL: part(-.12, .42), legR: part(.12, .42) };
}
const pose = (r: PersonRig) => Object.values(r).map(o => [o.position.toArray(), o.rotation.toArray(), o.scale.toArray()]);

test('exported regalia has every moving part, clean normals, thin-detail markers and a bounded budget', () => {
  const glb = openModel('king-regalia');
  for (const part of KING_PARTS) assert.ok(glb.byName(part) >= 0, part);
  assert.ok(glb.triangles() < 23000);
  assert.ok(bytes.length < 1_350_000);
  assert.ok(glb.materials().includes('FurDetail__no_outline'));
  for (const mesh of glb.gltf.meshes) for (const p of mesh.primitives) assert.ok(p.attributes.NORMAL !== undefined);
  const box = glb.bounds();
  assert.ok(box.min.y > .015 && box.min.y < .15);
  assert.ok(box.max.y > 2.0 && box.max.y < 2.1);
});

test('loaded pieces preserve rig animation, floor clearance, held props and independent cape geometry', async () => {
  const r = rig(), before = pose(r);
  const outfit = new KingOutfit(r, KING, undefined, undefined, async () => source);
  assert.equal(await outfit.ready, true);
  const part = (name: string) => r.root.getObjectByName(`king_${name}`)!;
  const settle = (walk: number, airborne: boolean, sit: number, free = true) => {
    for (let i=0;i<120;i++) outfit.update(1/60, i/60, walk, airborne, sit, 1.57, free);
    r.root.updateMatrixWorld(true);
    return new THREE.Box3().setFromObject(part('cape'));
  };
  const capeMesh = part('cape').children.find((m) => (m as THREE.Mesh).isMesh) as THREE.Mesh;
  outlineNormals(capeMesh.geometry);
  const standing = settle(0,false,0), walking = settle(1,false,0), jumping = settle(0,true,0), sitting = settle(0,false,1);
  outlineNormals(capeMesh.geometry);
  assert.equal(capeMesh.geometry.attributes.outlineNormal, capeMesh.geometry.attributes.normal, 'deformed cloth uses its updated normals');
  assert.ok(walking.min.z < standing.min.z - .05);
  assert.ok(jumping.min.y > standing.min.y + .05);
  assert.ok(sitting.min.y + .2 > .6);
  settle(0,false,0,false);
  assert.equal(part('scepter').visible, false);
  assert.deepEqual(pose(r), before);
  const crown = new THREE.Box3().setFromObject(part('crown'));
  assert.ok(crown.min.y > 1.65 && crown.max.y < 2.1, 'exporter axis conversion is preserved');
  const a=kingModelParts(source), b=kingModelParts(source);
  const ga=(a.cape.children[0] as THREE.Mesh).geometry, gb=(b.cape.children[0] as THREE.Mesh).geometry;
  assert.notEqual(ga,gb);
  const sharedSkin = new THREE.MeshToonMaterial();
  const detailed = kingModelParts(source, sharedSkin);
  detailed.scepter.traverse(o => {
    if (o instanceof THREE.Mesh && o.material === sharedSkin) assert.equal(drawsOutline(o), false);
  });
  assert.deepEqual(sharedSkin.userData, {});
  outfit.dispose();
  assert.equal(r.head.children.length,0);
});

test('failed and stale loads leave a visible fallback or a fully undressed character', async () => {
  const r=rig();
  const failed=new KingOutfit(r,KING,undefined,undefined,async()=>{throw new Error('offline');});
  assert.equal(await failed.ready,false);
  assert.ok(r.head.children.length>0);
  failed.dispose();
  let finish!: (g: THREE.Group)=>void;
  const pending=new KingOutfit(r,KING,undefined,undefined,()=>new Promise(resolve=>{finish=resolve;}));
  pending.dispose(); finish(source);
  assert.equal(await pending.ready,false);
  assert.equal(r.head.children.length,0);
  assert.equal(r.armL.children.length,0);
});

test('portrait replaces the base face, blinks independently and restores it when undressed', async () => {
  const r = rig();
  const oldFace = new THREE.Group();
  const talkingMouth = new THREE.Mesh(new THREE.SphereGeometry(.06), new THREE.MeshBasicMaterial());
  oldFace.add(talkingMouth); r.head.add(oldFace);
  const outfit = new KingOutfit(r, KING, undefined, undefined, async () => source);
  assert.equal(await outfit.ready, true);
  assert.ok(oldFace.parent === null, 'even a subsequently visible talking mouth stays outside the rendered head');
  talkingMouth.visible = true;
  const eyes: THREE.Mesh[] = [];
  r.head.traverse(o => { if (o instanceof THREE.Mesh && o.morphTargetDictionary?.blink !== undefined) eyes.push(o); });
  assert.equal(eyes.length, 6);
  const copy = kingModelParts(source);
  const otherEye = copy.face.getObjectByName(eyes[0].name) as THREE.Mesh;
  outfit.face!.blink();
  outfit.update(.075, 0, 0, false, 0, 0, true);
  assert.ok(eyes.filter(o => o.visible).every(o => o.morphTargetInfluences![o.morphTargetDictionary!.blink] > .95));
  assert.equal(otherEye.morphTargetInfluences![otherEye.morphTargetDictionary!.blink], 0);
  outfit.update(.1, .1, 0, false, 0, 0, true);
  assert.ok(eyes.every(o => o.morphTargetInfluences![o.morphTargetDictionary!.blink] === 0));
  outfit.dispose();
  assert.equal(oldFace.parent, r.head);
  assert.deepEqual(r.head.children, [oldFace]);
});

test('round eyes look and blink, laughter lasts two seconds then restores them without moving the head', async () => {
  const r = rig();
  const outfit = new KingOutfit(r, KING, undefined, undefined, async () => source);
  assert.equal(await outfit.ready, true);
  const round: THREE.Mesh[] = [], laugh: THREE.Mesh[] = [];
  r.head.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    if (o.name.startsWith('Round_eye')) round.push(o);
    if (o.name.startsWith('Laugh_eye')) laugh.push(o);
  });
  assert.equal(round.length, 4, 'both round eyes include independent white highlights');
  assert.equal(laugh.length, 2, 'both crescent eyes stay in the same GLB');
  assert.ok(round.every(o => o.visible) && laugh.every(o => !o.visible));
  const before = pose(r), x = round[0].position.x;
  outfit.face!.look(1, 0);
  outfit.face!.update(.05);
  assert.ok(round[0].position.x > x, 'the actual visible eye turns toward the speaker');
  outfit.face!.set('laugh');
  assert.ok(laugh.every(o => o.visible) && round.every(o => !o.visible));
  outfit.face!.blink(); outfit.face!.update(.075);
  assert.ok(laugh.every(o => o.morphTargetInfluences![o.morphTargetDictionary!.blink] === 0), 'laughing eyes do not blink');
  outfit.face!.update(1.8);
  assert.ok(laugh.every(o => o.visible), 'still laughing before two seconds');
  outfit.face!.update(.13);
  assert.ok(round.every(o => o.visible) && laugh.every(o => !o.visible), 'round eyes return automatically');
  outfit.face!.set('laugh'); outfit.face!.update(1.9); outfit.face!.set('laugh'); outfit.face!.update(.2);
  assert.ok(laugh.every(o => o.visible), 'a new event renews the two-second expression');
  outfit.face!.set('smile');
  assert.ok(round.every(o => o.visible) && laugh.every(o => !o.visible));
  assert.deepEqual(pose(r), before);
  outfit.dispose();
});


test('five expressions deform the actual GLB eyes and mouth with fixed thinking gaze and blink rules', async () => {
  const r = rig(), before = pose(r);
  const outfit = new KingOutfit(r, KING, undefined, undefined, async () => source);
  assert.equal(await outfit.ready, true);
  const face = outfit.face!;
  const meshes: THREE.Mesh[] = [];
  r.head.traverse(o => { if (o instanceof THREE.Mesh) meshes.push(o); });
  const round = meshes.filter(o => o.name.startsWith('Round_eye'));
  const laugh = meshes.filter(o => o.name.startsWith('Laugh_eye'));
  const ink = round.filter(o => (o.material as THREE.Material).name === 'EyeInk__no_outline');
  const mouth = meshes.find(o => o.name === 'Mouth')!;
  assert.ok(mouth, 'the switchable mouth exists in the exported model');
  const weight = (mesh: THREE.Mesh, key: string) => mesh.morphTargetInfluences![mesh.morphTargetDictionary![key]];
  const box = (mesh: THREE.Mesh) => new THREE.Box3().setFromObject(mesh, true);
  const height = (mesh: THREE.Mesh) => box(mesh).getSize(new THREE.Vector3()).y;
  const neutralHeight = height(ink[0]);
  const neutralMouth = box(mouth);
  face.set('surprise');
  assert.ok(Math.abs(height(ink[0]) / neutralHeight - 1.3) < .02, 'surprise eyes grow 1.3 times');
  assert.ok(height(mouth) > .055, 'O mouth has a real vertical opening');
  for (const expression of ['smile', 'laugh', 'surprise', 'think', 'sleepy'] as const) {
    face.set(expression);
    assert.ok(ink.every(o => o.visible === (expression !== 'laugh')));
    assert.ok(laugh.every(o => o.visible === (expression === 'laugh')));
    assert.equal(weight(mouth, 'laugh'), expression === 'laugh' ? 1 : 0);
    assert.equal(weight(mouth, 'surprise'), expression === 'surprise' ? 1 : 0);
    assert.equal(weight(mouth, 'flat'), expression === 'think' || expression === 'sleepy' ? 1 : 0);
    face.blink(); face.update(.075);
    if (expression === 'laugh' || expression === 'sleepy') {
      assert.ok([...round, ...laugh].every(o => weight(o, 'blink') === 0));
    } else {
      assert.ok(ink.every(o => weight(o, 'blink') > .99), expression);
      assert.ok(height(ink[0]) < neutralHeight * .15, 'visible eyes close even when enlarged');
    }
    face.update(.1);
  }
  face.set('smile'); face.look(0, 0); face.update(0);
  const neutral = round.map(o => o.position.clone());
  face.set('think'); face.look(-1, -1); face.update(0);
  const thinking = round.map(o => o.position.clone());
  assert.ok(thinking.every((p, i) => p.x > neutral[i].x && p.y > neutral[i].y), 'character left is +X; eyes look left and up');
  face.look(1, 1); face.update(0);
  assert.deepEqual(round.map(o => o.position.toArray()), thinking.map(p => p.toArray()));
  face.update(10);
  assert.equal(weight(mouth, 'flat'), 1, 'thinking persists');
  assert.ok(height(mouth) < .012, 'thinking mouth is flat');
  face.set('sleepy'); face.update(10);
  assert.ok(ink.every(o => weight(o, 'sleepy') === 1), 'sleepiness persists');
  assert.equal(round.filter(o => o.visible).length, 2, 'upper highlights disappear behind the lid');
  assert.ok(Math.abs(height(ink[0]) / neutralHeight - .5) < .03, 'upper lid hides half the eye');
  face.set('smile'); face.look(0, 0); face.update(0);
  assert.deepEqual(round.map(o => o.position.toArray()), neutral.map(p => p.toArray()));
  assert.ok(box(mouth).min.distanceTo(neutralMouth.min) < 1e-6);
  assert.ok(box(mouth).max.distanceTo(neutralMouth.max) < 1e-6);
  assert.deepEqual(pose(r), before);
  outfit.dispose();
});

// The cushion is ground truth: the test builds it, and KingOutfit measures it the way it does in the office.
const cushions: [string, number, number, number, () => THREE.Object3D][] = [
  ...[[.5, .7], [.62, 1.1]].map(([top, depth]): [string, number, number, number, () => THREE.Object3D] => [`a ${top} high, ${depth} deep sofa`, top, 1.2, depth, () => {
    const seat = new THREE.Group();
    seat.userData.interact = { kind: 'seat' };
    seat.add(new THREE.Mesh(new THREE.BoxGeometry(1.2, .12, depth)).translateY(top - .06));
    seat.add(new THREE.Mesh(new THREE.BoxGeometry(1.2, .7, .1)).translateY(top + .35).translateZ(-depth / 2));
    return seat;
  }]),
  // The office chair (boss and guest chairs), turned to face +z like the king: its 0.62 x 0.58 cushion is 0.1 thick at 0.5.
  ['the office chair', .55, .62, .58, () => chair('#888').rotateY(Math.PI)],
];
for (const [name, top, width, depth, build] of cushions) {
  test(`seated on ${name}, the king's robe stays out of the cushion and the standing hem comes back`, async () => {
    const scene = new THREE.Scene(), r = rig();
    scene.add(build(), r.root);
    const outfit = new KingOutfit(r, KING, undefined, undefined, async () => source);
    assert.equal(await outfit.ready, true);
    const skirt = r.root.getObjectByName('king_skirt')!;
    const points = () => {
      r.root.updateMatrixWorld(true);
      const out: THREE.Vector3[] = [];
      skirt.traverse(o => {
        if (!(o instanceof THREE.Mesh)) return;
        const p = o.geometry.attributes.position;
        for (let i = 0; i < p.count; i++) out.push(new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld));
      });
      return out;
    };
    const bounds = () => new THREE.Box3().setFromPoints(points());
    outfit.update(1, 0, 0, false, 0, 0, true);
    const standing = bounds();
    // As person.ts poses a seated king before the outfit lifts the hips onto the measured cushion.
    r.body.position.y = top - .42;
    r.legL.rotation.x = r.legR.rotation.x = -Math.PI / 2;
    r.armL.rotation.x = r.armR.rotation.x = -.3;
    outfit.update(1, 0, 0, false, 1, 0, true);
    const seated = points();
    const inside = seated.filter(p => Math.abs(p.x) < width / 2 && Math.abs(p.z) < depth / 2);
    assert.ok(inside.length > 50, 'part of the robe rests over the cushion');
    const low = Math.min(...inside.map(p => p.y));
    assert.ok(low >= top, `robe inside the cushion: ${low} < ${top}`);
    assert.ok(Math.max(...seated.map(p => p.z)) > depth / 2, 'the folded hem reaches forward past the front edge');
    r.body.position.set(0, 0, 0);
    outfit.update(1, 0, 0, false, 0, 0, true);
    assert.ok(bounds().min.distanceTo(standing.min) < 1e-5);
    assert.ok(bounds().max.distanceTo(standing.max) < 1e-5);
    outfit.dispose();
  });
}

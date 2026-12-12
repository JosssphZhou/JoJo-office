import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import WebSocket from 'ws';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Vector3, AnimationMixer, SkinnedMesh } from 'three';
import { NO_FEATURES, featuresFromEnv } from '../src/shared/features.js';
import { dogAt, type DogState } from '../src/shared/dog.js';
import { loadConfig } from '../src/server/config.js';
import { startServer } from '../src/server/server.js';
import { startVisitorServer } from '../src/server/visitor/server.js';
import { Dog } from '../src/server/dog.js';
import { createDogPack } from '../src/server/dog-pack.js';
import { Court } from '../src/server/court.js';
import { PetMoods } from '../src/server/petmood/director.js';
import { openModel } from './glb.js';

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function port() {
  return await new Promise<number>((resolve) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => resolve(p)); });
  });
}
function files(t: test.TestContext) {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-dog-pack-'));
  const publicDir = path.join(home, 'public');
  mkdirSync(publicDir);
  writeFileSync(path.join(publicDir, 'index.html'), '<!doctype html><html><head></head><body></body></html>');
  t.after(() => rmSync(home, { recursive: true, force: true }));
  return { home, publicDir };
}
async function connect(t: test.TestContext, base: string) {
  const ws = new WebSocket(`ws://${base}/ws?name=DogTester`, { headers: { origin: `http://${base}` } });
  const inbox: any[] = [];
  ws.on('message', (raw) => inbox.push(JSON.parse(raw.toString())));
  t.after(() => ws.terminate());
  const until = async (predicate: (m: any) => boolean) => {
    for (let i = 0; i < 500; i++) { const m = inbox.find(predicate); if (m) return m; await pause(10); }
    assert.fail(`missing message; received ${inbox.map(m => m.t).join(',')}`);
  };
  return { ws, inbox, until };
}

for (const enabled of [false, true]) test(`real office entrance: DOG_PACK=${enabled ? '1' : 'unset'}, correct page and dog snapshot`, async (t) => {
  const { home, publicDir } = files(t);
  const p = await port();
  const cfg = loadConfig(['--home', home, '--password', 'fixture', '--port', String(p), '--host', '127.0.0.1']);
  cfg.source = 'herdr';
  const features = featuresFromEnv(enabled ? { AGENT_OFFICE_DOG_PACK: '1' } : {});
  const office = await startServer(cfg, { publicDir, features, herdr: { pollMs: 100_000, eventsFile: path.join(home,'events.jsonl'), projectsFile: path.join(home,'projects.json'), run: async () => '[]' } });
  t.after(() => office.shutdown());
  const base = `127.0.0.1:${p}`;
  const html = await (await fetch(`http://${base}/`)).text();
  assert.ok(html.includes(`"dogPack":${enabled}`));
  const { ws, inbox, until } = await connect(t, base);
  const welcome = await until((m) => m.t === 'welcome');
  assert.equal(welcome.dog.name, '不理');
  if (!enabled) { assert.equal(welcome.dog.companions, undefined); return; }
  const dogs = welcome.dog.companions as DogState[];
  assert.deepEqual(dogs.map(d => [d.id,d.name,d.breed]), [['dajiao','大脚','golden'],['boluo','菠萝','mameshiba']]);
  // Failure path: remote petting must not reach a companion.
  ws.send(JSON.stringify({ t: 'dog.pet', id: 'dajiao' }));
  await pause(100);
  assert.equal(inbox.some(m => m.t === 'dog' && m.dog.companions?.[0].petBy), false);
  // Real presence message, then the existing E-pat message addressed to this dog.
  const at = dogAt(dogs[0], dogs[0].elapsed / 1000);
  ws.send(JSON.stringify({ t: 'move', x: at.x, y: 0, z: at.z+1, rotY: 0, moving: false }));
  ws.send(JSON.stringify({ t: 'dog.pet', id: 'dajiao' }));
  const pat = await until(m => m.t === 'dog' && m.dog.companions?.[0].petBy === 'DogTester');
  assert.equal(pat.dog.companions[0].act, 'wag');
  assert.equal(pat.dog.companions[1].petBy, undefined);
  const first = pat.dog.companions[0];
  assert.ok(Number.isFinite(first.petAt), 'real accepted pat has a stable identity');
  assert.ok(first.petElapsed >= 0 && first.petElapsed < 1000, 'real pat age is independent of movement');
  await pause(425);
  ws.send(JSON.stringify({ t: 'dog.pet', id: 'dajiao' }));
  const next = await until(m => m.t === 'dog' && m.dog.companions?.[0].petAt > first.petAt);
  assert.equal(next.dog.companions[0].petBy, 'DogTester');
  assert.ok(next.dog.companions[0].petElapsed < 1000);
});

test('visitor entry suppresses personal pets even when the private flag is set in its environment', async (t) => {
  const { home, publicDir } = files(t);
  const old = process.env.AGENT_OFFICE_DOG_PACK;
  process.env.AGENT_OFFICE_DOG_PACK = '1';
  t.after(() => { if (old === undefined) delete process.env.AGENT_OFFICE_DOG_PACK; else process.env.AGENT_OFFICE_DOG_PACK = old; });
  const office = await startVisitorServer({ port: 0, publicDir, stateDir: path.join(home,'state'), seed: 7 });
  t.after(() => office.shutdown());
  const base = `127.0.0.1:${office.port}`;
  assert.ok((await (await fetch(`http://${base}/`)).text()).includes('"dogPack":false'));
  const { until } = await connect(t, base);
  const welcome = await until(m => m.t === 'welcome');
  assert.equal(welcome.dog.companions, undefined);
});

test('the existing mood director reaches both companions and clearing the shared feeling clears both', async (t) => {
  const { home } = files(t);
  const dog = new Dog('herdr-all', home, { people: () => [], workers: () => [], send: () => {} });
  t.after(() => dog.stop());
  const env = { people: () => [], wing: () => 0, court: new Court(), ballChanged: () => {} };
  assert.equal(createDogPack(dog,'herdr-all',env), undefined);
  assert.equal(createDogPack(dog,'another-floor',env,true), undefined);
  dog.companions = createDogPack(dog,'herdr-all',env,true);
  const moods = new PetMoods({ floorId:'herdr-all', wing:()=>0, workers:()=>[], people:()=>[], dog, cat:{direct:()=>true,setFeeling:()=>{}} }, {
    log:()=>{}, ask:async()=>({ dog:{mood:'happy',act:'lie',place:'stay',confidence:.9},cat:{mood:'calm',act:'sit',place:'stay',confidence:.9} }),
  });
  t.after(() => moods.stop());
  await moods.poll();
  for (const d of dog.view().companions!) assert.equal(d.feeling?.mood,'happy');
  dog.setFeeling({ mood:'worried',trigger:'boss_away',place:'stay',confidence:.9 });
  assert.equal(dog.view().companions![0].feeling?.mood,'worried');
  assert.equal(dog.view().companions![1].feeling?.mood,'calm');
  dog.setFeeling(undefined);
  assert.ok(dog.view().companions!.every(d=>d.feeling===undefined));
});

test('exported companions really load in GLTFLoader with the shared rig and clips, and keep the intended scale', async () => {
  for (const breed of ['golden','mameshiba']) {
    const bytes = readFileSync(new URL(`../src/client/models/dog-${breed}.glb`,import.meta.url));
    const model = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength), '');
    for (const bone of ['hips','spine','chest','head','jaw','eye_L','eye_R','tail_1','socket_head','socket_back','socket_neck','socket_nose']) assert.ok(model.scene.getObjectByName(bone),`${breed}: ${bone}`);
    for (const clip of ['walk','run','stand','wag','sniff','sit','bark','lie','nap']) assert.ok(model.animations.some(c=>c.name===clip));
    assert.ok(bytes.length < 2_000_000);
    const mixer = new AnimationMixer(model.scene);
    const point = new Vector3();
    for (const clip of model.animations) {
      mixer.stopAllAction();
      mixer.clipAction(clip).play();
      for (let frame = 0; frame < 8; frame++) {
        mixer.setTime(clip.duration * frame / 8);
        model.scene.updateMatrixWorld(true);
        let floor = Infinity;
        model.scene.traverse(o => {
          if (!(o instanceof SkinnedMesh)) return;
          o.skeleton.update();
          for (let i = 0; i < o.geometry.getAttribute('position').count; i++) {
            o.getVertexPosition(i, point).applyMatrix4(o.matrixWorld);
            assert.ok(point.toArray().every(Number.isFinite));
            floor = Math.min(floor, point.y);
          }
        });
        assert.ok(floor > -.01, `${breed} ${clip.name} at ${frame}/8: floor ${floor}`);
      }
    }
    mixer.stopAllAction();
  }
  const size = (breed:string) => openModel(`dog-${breed}`).bounds().getSize(new Vector3());
  assert.ok(size('golden').y > size('corgi_long').y * 1.2);
  const small=size('mameshiba'), shiba=size('shiba');
  for (const axis of ['x','y','z'] as const) assert.ok(Math.abs(small[axis]/shiba[axis]-.75)<.035,`${axis}: bean shiba is three quarters size`);
});


test('the pack reaches the real court ball and can nose it again after its first floor bounce', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'] });
  t.mock.method(Math, 'random', () => .5);
  // Companions live in the lobby, which has no desks or overflow beanbags.
  const lobby = { sides: 0, head: false, dice: true, gacha: true, photo: true, bossCorner: true, wardrobe: true };
  const { home } = files(t);
  const dog = new Dog('herdr-all', home, { people:()=>[], workers:()=>[], send:()=>{}, wing:()=>lobby });
  const court = new Court();
  dog.companions = createDogPack(dog, 'herdr-all', { people:()=>[], wing:()=>lobby, court, ballChanged:()=>{} }, true);
  t.after(()=>dog.stop());
  const nudges = new Set<string>();
  for (let seconds=0; seconds<400; seconds++) {
    // MockTimers batches a large tick's callbacks at one Date.now(). Advance the shared motion
    // clock as it runs in the office, then sample each second as before.
    for (let step=0; step<20; step++) t.mock.timers.tick(50);
    const shot=court.state().shot;
    if (shot) {
      assert.match(shot.by, /^dog-pack-/);
      nudges.add(`${shot.x},${shot.z}`);
    }
  }
  assert.ok(nudges.size>=2, `the dogs must actually move the same ball more than once; got ${nudges.size}`);
  assert.ok(court.take('person'));
  for (let step=0; step<3000; step++) t.mock.timers.tick(50);
  assert.equal(court.state().holder,'person','dogs never steal the held ball');
});

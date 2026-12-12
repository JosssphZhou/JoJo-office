import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { ASHTRAY, BALCONY } from '../src/shared/layout';

// The boss's stand-in smoking at the balcony railing (features/away/actor.ts), dressed plain and as the
// king with the real regalia: nothing of it, head, crown, hands or cape, goes through the handrail or the
// glass under it, and it stands clear of the ashtray.

// The page's bits the test runner has none of: a canvas for the name tag, and the regalia read off disk.
const context = new Proxy({ createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }), measureText: () => ({ width: 10 }) }, { get: (t, k) => Reflect.get(t, k) ?? (() => {}) });
Object.defineProperty(globalThis, 'document', { configurable: true, value: { documentElement: {}, createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => context }) } });
(globalThis as any).getComputedStyle = () => ({ getPropertyValue: () => '' });
Object.defineProperty(globalThis, 'window', { configurable: true, value: globalThis });
(globalThis as any).ProgressEvent ??= class extends Event { constructor(type: string, init: object = {}) { super(type); Object.assign(this, init); } };
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL) => {
  const url = String((input as Request).url ?? input);
  return url.startsWith('file:') ? new Response(readFileSync(new URL(url))) : realFetch(input);
}) as typeof fetch;
const { AwayActor } = await import('../src/client/features/away/actor');
const { SmokeRings } = await import('../src/client/features/away/fx');
const { KING } = await import('../src/client/world/character/person-king');
const { SMOKE_CYCLE } = await import('../src/client/world/character');
const { pathFor } = await import('../src/client/features/away/beats');
const { STUB_TIME } = await import('../src/client/features/away/poses');

/** The handrail's inner face (it runs along BALCONY.maxZ - 0.06, 0.12 deep); the glass is further out. */
const RAIL = BALCONY.maxZ - 0.12;

/** The stand-in at the railing, plain or as the king: smoking there, then putting it out before turning back. How far forward it reaches, and how near the ashtray. */
async function atRailing(king: boolean) {
  const actor = new AwayActor(new THREE.Scene(), () => {}, new SmokeRings());
  if (king) {
    actor.person.setKing(KING);
    const end = Date.now() + 10_000;
    while (!actor.person.root.getObjectByName('king_cape')) {
      assert.ok(Date.now() < end, 'the regalia loaded');
      await new Promise((r) => setTimeout(r, 20));
    }
  }
  let front = -Infinity;
  let ashtray = Infinity;
  const v = new THREE.Vector3();
  let t = 0;
  const play = (seconds: number, settle: number) => {
    for (let i = 0; i < 60 * seconds; i++, t += 1 / 60) {
      actor.step(1 / 60, t);
      if (i < 60 * settle || i % 6) continue;
      actor.person.root.updateMatrixWorld(true);
      actor.person.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        for (let p: THREE.Object3D | null = m; p; p = p.parent) if (!p.visible) return;
        const pos = m.geometry.attributes.position;
        for (let j = 0; j < pos.count; j++) {
          v.fromBufferAttribute(pos, j).applyMatrix4(m.matrixWorld);
          front = Math.max(front, v.z);
          // The ashtray's bowl (0.2 m round) is up to about 1 m off the deck.
          if (v.y < 1.05) ashtray = Math.min(ashtray, Math.hypot(v.x - ASHTRAY.x, v.z - ASHTRAY.z) - 0.2);
        }
      });
    }
  };
  // Through a whole drag on the cigarette and a few breaths, once they've settled into it.
  actor.play('lean', null, true);
  play(SMOKE_CYCLE + 2, 1);
  // And back: stubbed out on the rail, then the turn round, from wherever they lit up.
  actor.play('stub-out', pathFor('stub-out', { x: ASHTRAY.x + 1.6, y: 0, z: ASHTRAY.z - 1 }, 0), true);
  play(STUB_TIME + 0.4, 0);
  return { front, ashtray };
}

for (const king of [false, true]) {
  test(`smoking at the railing and putting it out, ${king ? 'the king' : 'plain'}: behind the handrail, clear of the ashtray`, async () => {
    const { front, ashtray } = await atRailing(king);
    assert.ok(front <= RAIL - 0.02, `reaches ${(front - RAIL).toFixed(3)} m past the handrail's inner face`);
    assert.ok(ashtray >= 0.15, `${ashtray.toFixed(3)} m from the ashtray`);
  });
}

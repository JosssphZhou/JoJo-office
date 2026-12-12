// What the wardrobe puts on someone (a whole suit, and a name in each of five slots) goes out from the
// real entrances: a look someone sends or reconnects with keeps only the wardrobe's own names, each in
// its own slot (shared/wear-ids.ts), and that is the look the rest of the floor and a LAN visitor get.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { lanOffice } from './support/lan-visitor-office.js';
import { startVisitorServer } from '../src/server/visitor/server.js';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function socket(t: any, port: number, query = '') {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?floor=herdr-all${query}`, { origin: `http://127.0.0.1:${port}` });
  const inbox: any[] = [];
  ws.on('message', (raw) => inbox.push(JSON.parse(raw.toString())));
  t.after(() => ws.terminate());
  const until = async (fn: (m: any) => boolean, what: string) => {
    const end = Date.now() + 5000;
    while (!inbox.some(fn) && Date.now() < end) await wait(10);
    const found = inbox.find(fn);
    assert.ok(found, what);
    return found;
  };
  const welcome = await until((m) => m.t === 'welcome', 'is welcomed');
  return { inbox, until, welcome, id: welcome.you as string, send: (msg: object) => ws.send(JSON.stringify(msg)) };
}

/** Everything a forged look could slip in: unknown names, a name in the wrong slot, a sixth slot, the prototype's own names. */
const FORGED = {
  skin: 1,
  hair: 2,
  style: 3,
  suit: 'king',
  wear: { handR: 'coffee', head: 'no-such-hat', face: 'coffee', tail: 'coffee', back: { evil: 1 }, handL: '__proto__' },
};
const KEPT = { skin: 1, hair: 2, style: 3, suit: 'king', wear: { handR: 'coffee' } };
const wearParam = (wear: object) => `&wear=${encodeURIComponent(JSON.stringify(wear))}`;

test('a look someone sends keeps only the wardrobe names in their own slots, for the floor and a LAN visitor', async (t) => {
  const office = await lanOffice();
  t.after(office.cleanup);
  const boss = await socket(t, office.port, '&name=老板');
  const friend = await socket(t, office.port, '&name=Ada');
  const guest = await socket(t, office.lanPort, '&name=访客');
  assert.equal(guest.welcome.me.visitor, true);

  boss.send({ t: 'profile', name: '老板', color: '#a3122a', look: FORGED });
  const update = (m: any) => m.t === 'peer.update' && m.peer.id === boss.id;
  for (const who of [friend, guest]) assert.deepEqual((await who.until(update, 'hears the new look')).peer.look, KEPT);

  // Nothing the wardrobe has: no suit, and no wear at all rather than an empty one.
  friend.inbox.length = guest.inbox.length = 0;
  boss.send({ t: 'profile', name: '老板', color: '#a3122a', look: { skin: 1, hair: 2, style: 3, suit: 'emperor', wear: { handR: 'toString', head: 'constructor' } } });
  for (const who of [friend, guest]) assert.deepEqual((await who.until(update, 'hears the look taken off')).peer.look, { skin: 1, hair: 2, style: 3 });
});

test('a look in the address someone comes back with (a reload) keeps the wardrobe names too', async (t) => {
  const office = await lanOffice();
  t.after(office.cleanup);
  const boss = await socket(t, office.port, `&name=老板&skin=1&hair=2&style=3&suit=king${wearParam(FORGED.wear)}`);
  const guest = await socket(t, office.lanPort, '&name=访客');
  assert.deepEqual(guest.welcome.peers.find((p: any) => p.id === boss.id).look, KEPT);
  const junk = await socket(t, office.port, '&name=Ada&skin=1&hair=2&style=3&suit=emperor&wear=%7Bnot-json');
  assert.deepEqual((await boss.until((m) => m.t === 'peer.join' && m.peer.id === junk.id, 'sees them arrive')).peer.look, { skin: 1, hair: 2, style: 3 });
});

test('in the visitor office one visitor sees what the other has on, and no more', async (t) => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-wardrobe-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const publicDir = path.join(home, 'public');
  mkdirSync(publicDir);
  writeFileSync(path.join(publicDir, 'index.html'), '<!doctype html><html><head></head><body></body></html>');
  const office = await startVisitorServer({ port: 0, publicDir, stateDir: path.join(home, 'state'), seed: 7 });
  t.after(() => office.shutdown());
  const lin = await socket(t, office.port, `&name=Lin&skin=1&hair=2&style=3&suit=king${wearParam(FORGED.wear)}`);
  const sam = await socket(t, office.port, '&name=Sam');
  assert.deepEqual(sam.welcome.peers.find((p: any) => p.id === lin.id).look, KEPT);
  lin.send({ t: 'profile', name: 'Lin', color: '#06d6a0', look: { ...FORGED, suit: 'own' } });
  const update = await sam.until((m) => m.t === 'peer.update' && m.peer.id === lin.id, 'hears the new look');
  assert.deepEqual(update.peer.look, { ...KEPT, suit: 'own' });
});

test('the LAN door serves the wardrobe model files a visitor sees on someone, and nothing else by that name', async (t) => {
  const office = await lanOffice();
  t.after(office.cleanup);
  const get = async (file: string) => (await fetch(`http://127.0.0.1:${office.lanPort}/assets/${file}`)).status;
  writeFileSync(path.join(office.publicDir, 'assets', 'wear-knight-helmet-AbC_12.glb'), 'model');
  assert.equal(await get('wear-knight-helmet-AbC_12.glb'), 200);
  for (const file of ['wear-knight-helmet-AbC_12.glb.gz', 'wear-knight-helmet-AbC_12.png', 'wear-recording-AbC_12.glb']) {
    writeFileSync(path.join(office.publicDir, 'assets', file), 'must stay private');
    assert.equal(await get(file), 403, file);
  }
});

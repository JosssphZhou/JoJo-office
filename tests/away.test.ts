import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, renameSync, mkdirSync } from 'node:fs';
import http from 'node:http';
import { awayOffice, until } from './support/away-office.js';
import { awayRoute } from '../src/server/http/routes/away.js';
import { routesFor } from '../src/server/http/routes/index.js';
import { NO_FEATURES } from '../src/shared/features.js';
import { localRequest } from '../src/server/herdr/mode.js';

const MIN = 60000;
test('authenticated actions reach disk, GET /away, every browser and arriving floor views; idle returns and fallback use the same path', async t => {
  const o = await awayOffice(t);
  const boss = await o.connect(), other = await o.connect('Another User');
  assert.equal(boss.inbox[0].away.name, 'Away Test Boss');
  const steps = [
    [{ t: 'act', smoke: true }, 'smoke', 10],
    [{ t: 'away.out', pick: 'hour' }, 'out', 60],
    [{ t: 'away.ride' }, 'ride', 180],
  ] as const;
  for (const [msg, state, duration] of steps) {
    await boss.send(msg);
    const expected = { state, since: o.now(), until: o.now() + duration * MIN, source: 'office' };
    assert.deepEqual(o.status(), expected);
    assert.deepEqual(await (await fetch(o.base + '/away')).json(), expected);
    const shown = { state, since: expected.since, until: expected.until };
    assert.deepEqual(other.inbox.filter(m => m.t === 'away').at(-1).status, shown);
    const arrived = await o.connect('New Arrival');
    assert.deepEqual(arrived.inbox[0].away.status, shown);
    o.advance(42 * MIN); await o.idle(3 * MIN); await o.idle(1000);
    assert.equal(o.status().state, 'here'); assert.equal(o.status().source, 'idle');
  }
  o.advance(16 * MIN); await o.idle(16 * MIN);
  assert.deepEqual(o.status(), { state: 'idle', source: 'idle', since: o.now() - 16 * MIN, until: null });
  await o.idle(1000); assert.equal(o.status().state, 'here');
  assert.deepEqual(o.acts, []);
});

test('a visitor (unsigned) and someone arriving later get the state and its times, and nothing of where it is kept or what set it', async t => {
  const o = await awayOffice(t), boss = await o.connect(), visitor = await o.connect('Guest 1', false);
  await boss.send({ t: 'away.out', pick: 'hour' });
  await until(() => visitor.inbox.some(m => m.t === 'away'));
  const msg = visitor.inbox.find(m => m.t === 'away');
  assert.deepEqual(msg, { t: 'away', name: 'Away Test Boss', status: { state: 'out', since: o.now(), until: o.now() + 60 * MIN } });
  const late = await o.connect('Late Guest', false);
  assert.deepEqual(late.inbox[0].away, { name: 'Away Test Boss', status: { state: 'out', since: o.now(), until: o.now() + 60 * MIN } });
  for (const text of [JSON.stringify(visitor.inbox), JSON.stringify(late.inbox)]) {
    assert.equal(text.includes(o.file), false, 'no path to the state file');
    assert.equal(text.includes('"source"'), false, 'nothing of what set it');
  }
});

test('presence changes never type into the main pane: the state file and browsers still see smoking and coming back, and letters still go through', async t => {
  const o = await awayOffice(t), boss = await o.connect();
  await boss.send({ t: 'act', smoke: true }); assert.equal(o.status().state, 'smoke');
  o.advance(42 * MIN); await boss.send({ t: 'away.back' }); assert.equal(o.status().state, 'here');
  assert.deepEqual(boss.inbox.filter(m => m.t === 'away').map(m => m.status.state), ['smoke', 'here']);
  // The letter waits behind anything already queued for the main pane, so whatever the office typed shows up first.
  const letter = await fetch(o.base + '/office/mailbox', { method: 'POST', headers: { origin: o.base, 'content-type': 'application/json' }, body: JSON.stringify({ text: '在场测试' }) });
  assert.equal(letter.status, 200);
  assert.deepEqual(o.acts.map(a => a[1]), ['send-text', 'send-keys']);
  assert.ok(o.acts[0][3].includes('在场测试'));
});

test("the boss putting the cigarette out is back, however soon after the last time: a second smoke never leaves them away", async t => {
  const o = await awayOffice(t), boss = await o.connect(), other = await o.connect('Other');
  for (let i = 0; i < 2; i++) {
    await boss.send({ t: 'act', smoke: true });
    assert.equal(o.status().state, 'smoke');
    await boss.send({ t: 'act', smoke: false });
    assert.equal(o.status().state, 'here', `smoke ${i + 1} put out`);
  }
  // Only the boss's smoke is theirs to end, and only a smoke: out of the door, a cigarette put out is not back.
  await boss.send({ t: 'act', smoke: true });
  await other.send({ t: 'act', smoke: false });
  assert.equal(o.status().state, 'smoke');
  await boss.send({ t: 'away.back' });
  await boss.send({ t: 'away.out', pick: 'hour' });
  await boss.send({ t: 'act', smoke: false });
  assert.equal(o.status().state, 'out');
});

test('unsigned observers, wrong names, expired sessions and malformed picks cannot change presence', async t => {
  const o = await awayOffice(t), anonymous = await o.connect(undefined, false), other = await o.connect('Other'), boss = await o.connect();
  const initial = o.status();
  for (const c of [anonymous, other]) for (const msg of [{ t: 'act', smoke: true }, { t: 'away.out', pick: 'hour' }, { t: 'away.ride' }, { t: 'away.back' }]) await c.send(msg);
  for (const pick of ['invalid', null, 60, {}, ['hour']]) await boss.send({ t: 'away.out', pick });
  assert.deepEqual(o.status(), initial); assert.deepEqual(o.acts, []);
  // Ignored for presence only: everyone else still sees them light up on the balcony.
  for (const c of [anonymous, other]) await until(() => boss.inbox.some(m => m.t === 'peer.act' && m.id === c.inbox.find(w => w.t === 'welcome').you && m.smoke === true));
  // Invalidating the shared-password session after connection must be checked on the next message.
  o.server.accounts.setSharedPassword(false);
  await boss.send({ t: 'away.ride' });
  assert.deepEqual(o.status(), initial); assert.deepEqual(o.acts, []);
});

test('either missing setting disables routes, floor field, timers and actions', async t => {
  for (const option of [{ enabled: false }, { king: false }]) {
    const o = await awayOffice(t, option), c = await o.connect(undefined, false);
    assert.equal((await fetch(o.base + '/away')).status, 404);
    assert.equal('away' in c.inbox[0], false);
    await c.send({ t: 'away.ride' }); await c.send({ t: 'act', smoke: true }); await o.idle(20 * MIN);
    assert.equal(existsSync(o.file), false); assert.deepEqual(o.counts(), { reads: 0, schedules: 0, stopped: false });
    assert.deepEqual(o.acts, []);
  }
  assert.equal(routesFor(NO_FEATURES, {}).includes(awayRoute), false);
});

test('restart restores an overdue status; time estimates never mark someone back', async t => {
  const restore = { state: 'ride' as const, since: 1600000000000, until: 1600010800000, source: 'office' as const };
  const o = await awayOffice(t, { restore });
  assert.deepEqual(o.status(), restore); await o.idle(1000); assert.deepEqual(o.status(), restore);
  await o.idle(121000); await o.idle(4000); assert.equal(o.status().state, 'here');
});

test('half day and riding from the door use the agreed durations; explicit back resets until', async t => {
  const o = await awayOffice(t), boss = await o.connect();
  await boss.send({ t: 'away.out', pick: 'halfday' }); assert.equal(o.status().until, o.now() + 240 * MIN);
  await boss.send({ t: 'away.out', pick: 'ride' }); assert.equal(o.status().state, 'ride'); assert.equal(o.status().until, o.now() + 180 * MIN);
  await boss.send({ t: 'away.back' }); assert.equal(o.status().until, null);
});

test('ioreg failures leave state unchanged and polling retries; stop prevents pending updates', async t => {
  const o = await awayOffice(t), initial = o.status();
  o.failure(true); await o.idle(20 * MIN); assert.deepEqual(o.status(), initial); assert.equal(o.logs.length, 1);
  o.failure(false); await o.idle(20 * MIN); assert.equal(o.status().state, 'idle');
  o.server.shutdown(); await o.idle(1000); assert.equal(o.status().state, 'idle'); assert.equal(o.counts().stopped, true);
});

test('disk failure preserves previous state and sends neither event nor pane message', async t => {
  const o = await awayOffice(t), boss = await o.connect(), before = o.status();
  renameSync(o.file, o.file + '.saved'); mkdirSync(o.file);
  await boss.send({ t: 'away.ride' });
  assert.deepEqual(await (await fetch(o.base + '/away')).json(), before);
  assert.deepEqual(JSON.parse(readFileSync(o.file + '.saved', 'utf8')), before);
  assert.deepEqual(o.acts, []); assert.ok(!boss.inbox.some(m => m.t === 'away')); assert.equal(o.logs.length, 1);
});

test('GET /away refuses forged hosts, remote peers, proxied and cross-origin requests, in either source', async t => {
  const native = await awayOffice(t, { source: 'native' });
  assert.equal((await fetch(native.base + '/away')).status, 200);
  assert.equal((await fetch(native.base + '/away', { headers: { 'x-forwarded-for': '203.0.113.9' } })).status, 403);
  const o = await awayOffice(t);
  assert.equal((await fetch(o.base + '/away', { headers: { origin: 'https://elsewhere.example' } })).status, 403);
  const forged = await new Promise<number>((resolve, reject) => {
    const req = http.get(o.base + '/away', { headers: { host: 'forged.example' } }, res => { res.resume(); resolve(res.statusCode!); });
    req.on('error', reject);
  });
  assert.equal(forged, 403);
  for (const remoteAddress of ['192.168.1.1', '::1', undefined]) {
    const req = { headers: { host: new URL(o.base).host, 'x-forwarded-for': '127.0.0.1' }, socket: { remoteAddress } } as http.IncomingMessage;
    assert.equal(localRequest(req, o.cfg), false);
  }
});

test('a malformed persisted file is preserved, with no polling or notifications', async t => {
  const o = await awayOffice(t, { rawFile: '{incomplete' });
  assert.equal(readFileSync(o.file, 'utf8'), '{incomplete');
  assert.equal((await fetch(o.base + '/away')).status, 404);
  assert.deepEqual(o.counts(), { reads: 0, schedules: 0, stopped: false });
  assert.equal(o.logs.length, 1); assert.deepEqual(o.acts, []);
});


test('activity that starts a departure is not mistaken for returning from earlier inactivity', async t => {
  const o = await awayOffice(t), boss = await o.connect();
  await o.idle(3 * MIN);
  await boss.send({ t: 'act', smoke: true });
  await o.idle(1000);
  assert.equal(o.status().state, 'smoke');
  await o.idle(3 * MIN); await o.idle(1000);
  assert.equal(o.status().state, 'here');
});


test('real account login binds the name on the server and revocation takes effect immediately', async t => {
  const o = await awayOffice(t);
  assert.equal((await fetch(o.base + '/api/login')).status, 200);
  for (const name of ['Other Account', 'Away Test Boss']) {
    const invite = o.server.accounts.invite('test', 'member', name);
    assert.notEqual(typeof invite, 'string');
    if (typeof invite === 'string') throw Error(invite);
    const account = await o.server.accounts.join(invite.token, name, 'away-account-test-only');
    if (typeof account === 'string') throw Error(account);
    const res = await fetch(o.base + '/api/login', { method: 'POST', headers: { origin: o.base, 'content-type': 'application/json' }, body: JSON.stringify({ name, password: 'away-account-test-only' }) });
    assert.equal(res.status, 200);
    const c = await o.connect('Away Test Boss', res.headers.get('set-cookie')!.split(';')[0]);
    await c.send({ t: 'profile', name: 'Away Test Boss', color: '#ffffff' });
    await c.send({ t: 'away.ride' });
    assert.equal(o.status().state, name === 'Other Account' ? 'here' : 'ride');
    o.server.accounts.revoke(account.id);
    await c.send({ t: 'away.back' });
    assert.equal(o.status().state, name === 'Other Account' ? 'here' : 'ride');
  }
});


test('coming back after the idle fallback counts from the last touch of the keyboard or mouse, not from when 15 minutes ran out', async t => {
  const o = await awayOffice(t);
  o.advance(16 * MIN); await o.idle(16 * MIN);
  const left = o.now() - 16 * MIN;
  assert.equal(o.status().since, left);
  o.advance(26 * MIN); await o.idle(42 * MIN); await o.idle(1000);
  assert.equal(o.status().state, 'here');
  // A return seen on another device first: the idle time can't reach back before it.
  const back = o.now(); o.advance(16 * MIN); await o.idle(40 * MIN);
  assert.equal(o.status().since, back);
});

test('in herdr observation the boss signs in with the office password, and only then counts as the boss', async t => {
  const o = await awayOffice(t);
  const res = await fetch(o.base + '/api/login', { method: 'POST', headers: { origin: o.base, 'content-type': 'application/json' }, body: JSON.stringify({ password: 'away-test-only' }) });
  assert.equal(res.status, 200);
  const signed = await o.connect('Away Test Boss', res.headers.get('set-cookie')!.split(';')[0]);
  await signed.send({ t: 'away.ride' });
  assert.equal(o.status().state, 'ride');
});

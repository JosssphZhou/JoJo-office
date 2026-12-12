import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { lanOffice } from './support/lan-visitor-office.js';
import { signedCookie } from './support/visitor-auth.js';
import { GUARD_POST } from '../src/shared/guard-greeting.js';
import { STAIRS } from '../src/shared/layout.js';

const STAIRS_FOOT = STAIRS.fromX + 0.2;
import { until } from './support/away-office.js';

function connector(t: { after(fn: () => void): void }) {
  return async function connect(port: number, cookie = '', extra = '') {
    const origin = `http://127.0.0.1:${port}`;
    const ws = new WebSocket(origin.replace('http', 'ws') + '/ws?name=老板' + extra, { origin, headers: { cookie } });
    const inbox: any[] = [];
    ws.on('message', raw => inbox.push(JSON.parse(raw.toString())));
    t.after(() => ws.terminate());
    await until(() => inbox.some(m => m.t === 'welcome'));
    const send = async (msg: object) => {
      const at = Math.random(); ws.send(JSON.stringify(msg)); ws.send(JSON.stringify({ t: 'ping', at }));
      await until(() => inbox.some(m => m.t === 'pong' && m.at === at));
    };
    return { ws, inbox, send };
  };
}
const last = (inbox: any[]) => inbox.filter(m => m.t === 'guard.greeting').at(-1)?.state;
const passes = (inbox: any[]) => inbox.filter(m => m.t === 'guard.pass').at(-1)?.pass === true;

test('only the signed boss greets; visitors see it but cannot follow onto the loft', async t => {
  const office = await lanOffice();
  t.after(() => office.cleanup());
  const base = `http://127.0.0.1:${office.port}`;
  const connect = connector(t);
  const move = (x: number, y = 0) => ({ t: 'move', x, y, z: 12.1, rotY: Math.PI / 2, moving: true });
  const observer = await connect(office.lanPort, '', '&lite=1');
  const visitor = await connect(office.lanPort);
  const overview = await connect(office.port, await signedCookie(base, office), '&lite=1');
  for (const c of [observer, visitor, overview]) await c.send(move(0));
  assert.equal(visitor.inbox.filter(m => m.t === 'guard.greeting' && m.state.yielding).length, 0);
  for (const [name, role] of [['Member', 'member'], ['Other Admin', 'admin']] as const) {
    const invite = office.accounts.invite('fixture', role, name);
    assert.notEqual(typeof invite, 'string');
    await office.accounts.join((invite as { token: string }).token, name, 'guard-test-only');
    const response = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, password: 'guard-test-only' }) });
    assert.equal(response.status, 200);
    const other = await connect(office.port, response.headers.get('set-cookie')!.split(';')[0]);
    await other.send(move(0));
    assert.ok(!other.inbox.some(m => m.t === 'guard.greeting' && m.state.yielding), 'other signed accounts do not greet, even with a boss display name');
  }
  const boss = await connect(office.port, await signedCookie(base, office));
  await boss.send(move(0));
  const greeting = boss.inbox.find(m => m.t === 'guard.greeting' && m.state.yielding);
  assert.ok(greeting, 'signed boss approach must start a synchronized greeting');
  await until(() => visitor.inbox.some(m => m.t === 'guard.greeting' && m.state.yielding));
  assert.deepEqual(visitor.inbox.find(m => m.t === 'guard.greeting' && m.state.yielding).state, greeting.state);
  await boss.send({ ...move(0), z: GUARD_POST.z - 1.5 });
  const turned = boss.inbox.filter(m => m.t === 'guard.greeting').at(-1);
  assert.ok(Math.abs(turned.state.facing - Math.atan2(-GUARD_POST.x, -1.5)) < .01, 'guard follows the current boss position');
  for (const x of [-1, 0, 2, 0, -1]) await boss.send(move(x));
  const sequences = new Set(boss.inbox.filter(m => m.t === 'guard.greeting' && m.state.yielding).map(m => m.state.sequence));
  assert.equal(sequences.size, 1, 'nearby pacing bows once');
  await visitor.send(move(7.2, 2.2));
  const blocked = visitor.inbox.find(m => m.t === 'visitor.blocked');
  assert.deepEqual(blocked?.at, [2.4, 0, 12.1], 'server refuses tailgating while guard yields');
  const late = await connect(office.lanPort);
  assert.equal(late.inbox.find(m => m.t === 'welcome').guardGreeting.yielding, true, 'late visitor sees current pose');
  await boss.send(move(-2.2)); // Still close: stay aside without rearming the bow.
  await boss.send(move(0));
  assert.equal(new Set(boss.inbox.filter(m => m.t === 'guard.greeting' && m.state.yielding).map(m => m.state.sequence)).size, 1);
  await boss.send({ t: 'move', x: 13, y: 3, z: 11, rotY: 0, moving: true }); // At the desk upstairs.
  assert.equal(last(boss.inbox).yielding, false);
  await boss.send(move(-8)); // Out in the hall: the next approach bows again.
  await boss.send(move(0));
  assert.equal(new Set(boss.inbox.filter(m => m.t === 'guard.greeting' && m.state.yielding).map(m => m.state.sequence)).size, 2);
  boss.ws.close();
  await until(() => visitor.inbox.filter(m => m.t === 'guard.greeting').at(-1)?.state.yielding === false);
});

test('the boss coming down from the loft passes the guard; nobody else is let through', async t => {
  const office = await lanOffice();
  t.after(() => office.cleanup());
  const base = `http://127.0.0.1:${office.port}`;
  const connect = connector(t);
  const at = (x: number, y: number, z = 12.1) => ({ t: 'move', x, y, z, rotY: -Math.PI / 2, moving: true });
  const visitor = await connect(office.lanPort, '', '&localObserver=1&signedIn=1');
  const overview = await connect(office.port, await signedCookie(base, office), '&lite=1');
  const invite = office.accounts.invite('fixture', 'admin', 'Other Admin');
  await office.accounts.join((invite as { token: string }).token, 'Other Admin', 'guard-test-only');
  const login = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Other Admin', password: 'guard-test-only' }) });
  const other = await connect(office.port, login.headers.get('set-cookie')!.split(';')[0]);
  const boss = await connect(office.port, await signedCookie(base, office));
  await until(() => passes(boss.inbox));
  for (const c of [visitor, overview, other]) {
    await c.send(at(9.5, 3));
    await c.send(at(1, 0));
    assert.equal(passes(c.inbox), false, 'only the boss walks through the guard');
  }
  await boss.send(at(9.5, 3)); // The top of the stairs, on the loft.
  const above = last(boss.inbox);
  assert.equal(above?.yielding, true, 'the guard steps aside as the boss heads down');
  assert.equal(above.bow, false, 'no welcome bow for someone leaving');
  await boss.send(at(6, 1.5)); // Halfway down.
  await boss.send(at(STAIRS_FOOT, 0.2));
  await boss.send(at(1, 0));
  const states = boss.inbox.filter(m => m.t === 'guard.greeting').map(m => m.state);
  assert.ok(states.slice(states.indexOf(above)).every(s => s.yielding && !s.bow && s.sequence === above.sequence), 'aside all the way down, no bow');
  await boss.send(at(-8, 0));
  assert.equal(last(boss.inbox).yielding, false, 'back on post once the boss has gone');
});

for (const king of [undefined, '老板']) test(`trusted local owner greets, local overview does not (king=${king ?? 'unset'})`, async t => {
  const office = await lanOffice(undefined, { king });
  t.after(() => office.cleanup());
  for (const lite of [true, false]) {
    const origin = `http://127.0.0.1:${office.port}`;
    const ws = new WebSocket(origin.replace('http', 'ws') + '/ws?name=arbitrary' + (lite ? '&lite=1' : ''), { origin });
    const inbox: any[] = [];
    ws.on('message', raw => inbox.push(JSON.parse(raw.toString())));
    t.after(() => ws.terminate());
    await until(() => inbox.some(m => m.t === 'welcome'));
    ws.send(JSON.stringify({ t: 'move', x: GUARD_POST.x - 2, y: 0, z: GUARD_POST.z, rotY: 0, moving: true }));
    ws.send(JSON.stringify({ t: 'ping', at: 123 }));
    await until(() => inbox.some(m => m.t === 'pong'));
    assert.equal(inbox.some(m => m.t === 'guard.greeting' && m.state.yielding), !lite);
    assert.equal(passes(inbox), !lite, 'the local owner walks through the guard');
    ws.close();
  }
});

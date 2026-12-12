// The lobby's reception desk (shared/reception.ts, server/reception.ts, ws/handlers/reception.ts): what a guestbook
// note may say, that the book outlives a restart, and, on a real office with its LAN visitor entrance, that a
// visitor's note goes through the same checks as anyone's and that the channel does nothing else.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { MAX_NOTE, NOTES_KEPT, cleanNote, noteName, noteProblem } from '../src/shared/reception.js';
import { Guestbook } from '../src/server/reception.js';
import { lanOffice } from './support/lan-visitor-office.js';

test('a note is kept on one line with no hidden characters or markup, and refused when empty or too long', () => {
  assert.equal(cleanNote('<script>alert(1)</script>你好\u202e，<b>朋友</b>\n来了\u0007'), 'alert(1) 你好 ， 朋友 来了');
  assert.equal(cleanNote('a < b > c'), 'a c', 'anything between angle brackets is taken for markup');
  assert.equal(cleanNote('1 < 2'), '1 2');
  assert.equal(cleanNote(42), '');
  assert.equal(noteProblem(cleanNote('  <i></i> ')), 'empty');
  assert.equal(noteProblem('字'.repeat(MAX_NOTE)), null, 'a Chinese character counts once');
  assert.equal(noteProblem('字'.repeat(MAX_NOTE + 1)), 'long');
  assert.equal(noteName('<img src=x>阿岩\u200b'.repeat(4)), '阿岩 阿岩 阿岩 阿岩');
  assert.equal(noteName(''), '?');
});

test('the guestbook outlives a restart, keeps only the newest, and takes a broken or edited file as it should', (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'office-guestbook-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const book = new Guestbook(dir);
  assert.deepEqual(book.add('老板', '   '), { error: 'empty' });
  assert.deepEqual(book.add('老板', 'x'.repeat(MAX_NOTE + 1)), { error: 'long' });
  for (let i = 0; i < NOTES_KEPT + 5; i++) book.add('老板', `第 ${i} 条`, false, 1000 + i);
  const visitor = book.add('<b>小明</b>', '来串门', true, 5000);
  assert.ok(!('error' in visitor));
  const again = new Guestbook(dir);
  assert.equal(again.latest(1)[0].text, '来串门');
  assert.equal(again.latest(1)[0].name, '小明');
  assert.equal(again.latest(1)[0].visitor, true);
  assert.equal(again.latest(1000).length, NOTES_KEPT);
  assert.equal(again.latest(1000).at(-1)!.text, `第 ${5 + 1} 条`, 'the oldest went first');
  writeFileSync(path.join(dir, 'reception.json'), '{ not json');
  assert.deepEqual(new Guestbook(dir).latest(), []);
  writeFileSync(path.join(dir, 'reception.json'), JSON.stringify([{ id: 'a', name: '<i>x</i>', text: '<script>bad()</script>好', at: 1 }, { text: 'no time' }, { text: 'y'.repeat(500), at: 2 }]));
  assert.deepEqual(new Guestbook(dir).latest().map((n) => [n.name, n.text]), [['x', 'bad() 好']]);
});

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(fn: () => boolean, timeout = 3000) {
  const end = Date.now() + timeout;
  while (!fn() && Date.now() < end) await wait(10);
  assert.ok(fn(), 'expected the office to answer');
}
async function socket(t: test.TestContext, port: number, query = '') {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?name=访客${query}`, { origin: `http://127.0.0.1:${port}` });
  const inbox: any[] = [];
  ws.on('message', (raw) => inbox.push(JSON.parse(raw.toString())));
  t.after(() => ws.terminate());
  await until(() => inbox.some((m) => m.t === 'welcome'));
  /** Sends `msg`, then a ping, and waits for its pong: whatever `msg` led to has been sent by then. */
  const send = async (msg: object) => {
    const at = Math.random();
    ws.send(JSON.stringify(msg));
    ws.send(JSON.stringify({ t: 'ping', at }));
    await until(() => inbox.some((m) => m.t === 'pong' && m.at === at));
  };
  return { inbox, send, welcome: inbox.find((m) => m.t === 'welcome') };
}

test('a LAN visitor rings the bell and signs the guestbook through the same checks as anyone, and only that', async (t) => {
  const office = await lanOffice();
  t.after(office.cleanup);
  const boss = await socket(t, office.port, '&floor=herdr-all');
  const guest = await socket(t, office.lanPort);
  assert.equal(guest.welcome.me.visitor, true);
  assert.equal(guest.welcome.floor, 'herdr-all');
  await boss.send({ t: 'profile', name: '老板', color: '#4f86f7' });
  await guest.send({ t: 'profile', name: '小明', color: '#06d6a0' });
  const notes = (who: { inbox: any[] }) => who.inbox.filter((m) => m.t === 'reception.notes');

  // The bell: everyone in the lobby hears who rang it.
  await guest.send({ t: 'reception.ring' });
  await until(() => boss.inbox.some((m) => m.t === 'reception.rang' && m.by === '小明'));
  assert.ok(guest.inbox.some((m) => m.t === 'reception.rang' && m.by === '小明'), 'the ringer hears it from the office too');

  // A note with markup and a forged author: cleaned, under the visitor's own name, marked as a visitor's.
  await guest.send({ t: 'reception.sign', text: '<script>alert(1)</script>你好\u202e老板', name: '老板', visitor: false, at: 0, id: 'forged' });
  await until(() => notes(boss).length === 1);
  const [note] = notes(boss)[0].notes;
  assert.deepEqual([note.name, note.text, note.visitor], ['小明', 'alert(1) 你好 老板', true]);
  assert.notEqual(note.id, 'forged');
  assert.equal(notes(guest).length, 1, 'the visitor sees the board change too');

  // Too long, too soon, or not in the lobby: nothing goes in the book and nothing goes out.
  await guest.send({ t: 'reception.sign', text: '长'.repeat(500) });
  await guest.send({ t: 'reception.sign', text: '第二条来得太快' });
  const project = office.floors().find((f) => f.id.startsWith('herdr-project-'))!;
  await guest.send({ t: 'floor.go', floor: project.id });
  await wait(5_100);
  await guest.send({ t: 'reception.sign', text: '在项目层写的' });
  await guest.send({ t: 'reception.ring' });
  await wait(200);
  assert.equal(notes(boss).length, 1);
  assert.equal(boss.inbox.filter((m) => m.t === 'reception.rang').length, 1, 'the bell only rings in the lobby');
  const saved = JSON.parse(readFileSync(path.join(office.cfg.dataDir, 'reception.json'), 'utf8'));
  assert.deepEqual(saved.map((n: any) => n.text), ['alert(1) 你好 老板']);
  assert.ok(!JSON.stringify(saved).includes('<'));

  // Back in the lobby a new visitor finds the note on the board, and the boss's own note reaches visitors.
  const late = await socket(t, office.lanPort);
  assert.deepEqual(late.welcome.reception.notes.map((n: any) => n.text), ['alert(1) 你好 老板']);
  await boss.send({ t: 'reception.sign', text: '欢迎常来' });
  await until(() => late.inbox.some((m) => m.t === 'reception.notes' && m.notes[0].text === '欢迎常来' && !m.notes[0].visitor));
});

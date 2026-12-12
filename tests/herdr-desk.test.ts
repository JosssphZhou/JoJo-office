import test from 'node:test';
import assert from 'node:assert/strict';
import { cardLines, cleanReply, jump, readCard, reply, type DeskHost } from '../src/server/herdr/desk.js';
import { enterCommand, focusCommand, typeCommand } from '../src/server/herdr/commands.js';

/** A herdr that records what it was told, whose agent changes state after `takesAfter` presses of Return (never, if undefined). */
function fake(takesAfter?: number, fail: Set<string> = new Set()) {
  const acts: string[][] = [];
  let seq = 4;
  let status = 'blocked';
  let presses = 0;
  /** What was typed and has not been taken yet: it shows in the pane's last lines. */
  let typed = '';
  const host: DeskHost = {
    sleep: async () => {},
    async read(args) {
      if (args[0] === 'agent' && args[1] === 'get') return JSON.stringify({ result: { agent: { agent_status: status, state_change_seq: seq } } });
      if (args[0] === 'pane' && args[1] === 'read') return `\n  第一行  \n\n你想用哪个方案？\n  1. A\n  2. B\n${typed ? `❯ ${typed}\n` : ''}`;
      return '';
    },
    async act(args) {
      acts.push(args);
      if (fail.has(args[1])) return { ok: false, out: '' };
      if (args[1] === 'send-text') typed = args[3];
      if (args[1] === 'send-keys' && ++presses === takesAfter) { status = 'working'; seq++; typed = ''; }
      return { ok: true, out: '' };
    },
  };
  return { host, acts };
}

test('the herdr commands the office issues are exactly these', () => {
  assert.deepEqual(focusCommand('w9D:p9M'), ['agent', 'focus', 'w9D:p9M']);
  assert.deepEqual(typeCommand('w9D:p9M', '选 A'), ['pane', 'send-text', 'w9D:p9M', '选 A']);
  assert.deepEqual(enterCommand('w9D:p9M'), ['pane', 'send-keys', 'w9D:p9M', 'Enter']);
});

test('jumping to a pane focuses its agent, and says so when herdr refuses', async () => {
  const ok = fake();
  assert.deepEqual(await jump(ok.host, 'w1:p2'), { ok: true });
  assert.deepEqual(ok.acts, [['agent', 'focus', 'w1:p2']]);
  const bad = fake(undefined, new Set(['focus']));
  const r = await jump(bad.host, 'w1:p2');
  assert.equal(r.ok, false);
  assert.match(r.error!, /窗格/);
});

test('a reply is typed as one clean line, then Return is pressed once when the agent takes it', async () => {
  const { host, acts } = fake(1);
  const r = await reply(host, 'w1:p2', '  选 A\n\u001b[31m继续  ');
  assert.deepEqual(r, { ok: true, pressed: 1, confirmed: true });
  assert.deepEqual(acts, [['pane', 'send-text', 'w1:p2', '选 A [31m继续'], ['pane', 'send-keys', 'w1:p2', 'Enter']]);
});

test('Return is pressed again when the text only sat in the input box, up to three times in all', async () => {
  const second = fake(2);
  assert.deepEqual(await reply(second.host, 'w1:p2', '继续'), { ok: true, pressed: 2, confirmed: true });
  assert.deepEqual(second.acts.map((a) => a[1]), ['send-text', 'send-keys', 'send-keys']);
  const never = fake(undefined);
  const r = await reply(never.host, 'w1:p2', '继续');
  assert.deepEqual([r.ok, r.pressed, r.confirmed], [true, 3, false]);
  assert.equal(never.acts.filter((a) => a[1] === 'send-keys').length, 3);
});

test('Return is not pressed again when the text has gone from the pane, whatever the state says', async () => {
  const f = fake(undefined);
  const read = f.host.read;
  let first = true;
  // A menu took the text on the first Return: the pane no longer shows it, and the state hasn't moved yet.
  f.host.read = async (args) => (args[1] === 'read' && !first ? '菜单已经处理了\n' : (first = false, read(args)));
  const r = await reply(f.host, 'w1:p2', '继续');
  assert.deepEqual([r.ok, r.pressed, r.confirmed], [true, 1, false]);
});

test('nothing is sent for an empty reply, and a pane that is gone is reported', async () => {
  const empty = fake(1);
  assert.equal((await reply(empty.host, 'w1:p2', ' \n ')).ok, false);
  assert.deepEqual(empty.acts, []);
  const gone = fake(1, new Set(['send-text']));
  const r = await reply(gone.host, 'w1:p2', '继续');
  assert.equal(r.ok, false);
  assert.deepEqual(gone.acts.map((a) => a[1]), ['send-text'], 'no Return after a failed type');
});

test('a reply is cut to 500 characters and stripped of control characters', () => {
  assert.equal([...cleanReply('字'.repeat(900))].length, 500);
  assert.equal(cleanReply('a\tb\r\nc\u0000d'), 'a b c d');
  assert.equal(cleanReply(42), '');
});

test('a card shows the pane\'s last lines, blank ones left out', async () => {
  const { host } = fake();
  const card = await readCard(host, { workerId: 'h-x', paneId: 'w1:p2', origName: 'mgr-x', workspace: '主仓' });
  assert.deepEqual(card, { workerId: 'h-x', origName: 'mgr-x', workspace: '主仓', lines: ['  第一行', '你想用哪个方案？', '  1. A', '  2. B'] });
  assert.equal(cardLines(Array.from({ length: 40 }, (_, i) => `行${i}`).join('\n')).length, 14);
});

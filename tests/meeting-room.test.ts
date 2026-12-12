import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { blockingIssues, briefTitle, namedBriefs, taskFile, verdictOf } from '../src/server/herdr/meeting-files.js';
import { MeetingRoom } from '../src/server/herdr/meeting-room.js';
import type { HerdrAgent } from '../src/server/herdr/mapping.js';
import { VERDICT_LINGER, type RoomMeeting, type RoomState } from '../src/shared/meeting-room.js';

// The names and openings below are how the dispatcher's task folders really have them.

test('a task folder’s file names say which review, which round and what kind of file', () => {
  const cases: [string, ReturnType<typeof taskFile>][] = [
    ['审查任务书-办公室汉化-第1轮.md', { kind: 'brief', key: '办公室汉化', round: 1 }],
    ['审查报告-办公室汉化-第1轮.md', { kind: 'report', key: '办公室汉化', round: 1 }],
    ['审查任务书-1249-第1阶段第2轮.md', { kind: 'brief', key: '1249-第1阶段', round: 2 }],
    ['审查任务书-1249-第1阶段.md', { kind: 'brief', key: '1249-第1阶段', round: 1 }],
    ['审查报告-第4轮.md', { kind: 'report', key: '', round: 4 }],
    ['审查任务书.md', { kind: 'brief', key: '', round: 1 }],
    ['审查结论.md', { kind: 'report', key: '', round: 1 }],
    ['退修任务书-判断视图-第1轮.md', { kind: 'rework', key: '判断视图', round: 1 }],
    ['退修说明-第2项herdr-第1轮.md', { kind: 'rework', key: '第2项herdr', round: 1 }],
    ['退修任务书-2.md', { kind: 'rework', key: '', round: 2 }],
    ['退修1.md', { kind: 'rework', key: '', round: 1 }],
    ['开发任务书-办公室汉化.md', { kind: 'task', key: '办公室汉化', round: 1 }],
    ['任务书.md', { kind: 'task', key: '', round: 1 }],
    ['续接任务书.md', { kind: 'task', key: '', round: 1 }],
    ['交回.md', { kind: 'handoff', key: '', round: 1 }],
    // The developer's answer to a rework brief, a screenshot and a folder of evidence are none of these.
    ['退修结论.md', undefined],
    ['老板截图.png', undefined],
    ['审查证据-第5项README-第1轮-20261001-162347', undefined],
  ];
  for (const [name, want] of cases) assert.deepEqual(taskFile(name), want, name);
});

test('a report’s verdict is read from its opening, however the reviewer wrote it', () => {
  const cases: [string, ReturnType<typeof verdictOf>][] = [
    ['结论：通过\n审查引擎：gpt-6-sol\n', 'pass'],
    ['结论：不通过\n\n# 办公室汉化第 1 轮审查报告\n\n总状态：FAIL。必需的桌面截图另处于 BLOCKED 状态，不能据此放行。', 'fail'],
    ['通过\n范围：仅复查上一轮测试入口缺口', 'pass'],
    ['有挡路问题 2 个\n\n## Spec（任务要求）', 'fail'],
    ['# 第 4 轮独立审查报告\n\n结论：**PASS／通过本次代码审查**。Standards：通过；Spec：通过。', 'pass'],
    ['# 审查报告（第 1 轮）\n\n结论：**FAIL／不通过**。Standards：通过；Spec：不通过。', 'fail'],
    ['# #1173 独立审查结论（第 2 轮）\n\n**结论：BLOCKED / 阻塞（验证未完成，不能作为放行依据）。** 同一会话顺序检查', 'blocked'],
    ['# 夜间 Rust 工作目录修复：第 1 轮审查\n\n**结论：PASS（代码审查通过）。** 本机 launchd 配置尚未安装', 'pass'],
    ['结论：通过，无阻塞问题。', 'pass'],
    ['# 独立复审报告：任务空间自动关闭（第 2 轮）\n\n**完整任务：FAIL / 不通过。若拆为“自动收尾”与“清扫”两个任务**', 'fail'],
    // A report that hasn't said yet: the room shows a report is in, and no verdict.
    ['# 审查报告\n\n范围：main..feat/x，共 3 个提交。\n', undefined],
    ['', undefined],
  ];
  for (const [report, want] of cases) assert.equal(verdictOf(report), want, report.slice(0, 40));
});

test('what blocks delivery is listed from a report’s own headings, and nothing is made of a report that lists none', () => {
  const headings = '结论：不通过\n\n## 阻塞问题\n\n### 1. 真实模式在 80×24、三个工位时仍显示列表\n\n规格来源：补充第 3 项。\n\n1. 细节一\n2. 细节二\n\n### 2. 必需的桌面验证无法执行\n\n## 优化建议\n\n1. 换个写法\n';
  assert.deepEqual(blockingIssues(headings), { issues: ['真实模式在 80×24、三个工位时仍显示列表', '必需的桌面验证无法执行'], count: 2 });
  const list = '结论：不通过\n审查引擎：gpt-6-sol\n\n## 阻塞问题\n\n1. 【Spec，验收条件未达成】缺仓库时并非零状态写入。用户执行 `herdr-pipeline status` 时会写日志。\n\n## 优化建议\n\n- 【Standards】重复代码\n';
  assert.deepEqual(blockingIssues(list), { issues: ['缺仓库时并非零状态写入'], count: 1 });
  const spec = '# 第 1 轮\n\n**结论：FAIL。**\n\n## Standards\n\n1. **文档约束冲突，非独立阻断**：见下。\n\n## Spec\n\n**不通过，阻止交付 1 项；其余风险建议 2 项。**\n\n1. **阻止交付：点击后超时仍可能退回用量，使重试重复发送。** 说明。\n2. **建议：文件 input 的 ID 未转义。** 说明。\n';
  assert.deepEqual(blockingIssues(spec), { issues: ['点击后超时仍可能退回用量，使重试重复发送'], count: 1 });
  const labelled = '## 阻塞问题\n\n### S1：安装计划泄露已有 hook 中的密钥\n\n### 必须修复\n\n### P1：未满足明确的测试过程验收条件\n';
  assert.deepEqual(blockingIssues(labelled).issues, ['安装计划泄露已有 hook 中的密钥', '未满足明确的测试过程验收条件']);
  assert.deepEqual(blockingIssues('结论：通过\n\n## 阻塞问题\n\n无。\n\n## 优化建议\n\n1. 小事\n'), { issues: [], count: 0 });
  // A name with underscores in it keeps them.
  assert.deepEqual(blockingIssues('## 阻塞问题\n\n1. `gaze_command.hpp` 停止追踪后时间戳仍保留。\n').issues, ['gaze_command.hpp 停止追踪后时间戳仍保留']);
  assert.equal(blockingIssues(`## 阻塞问题\n\n1. ${'长'.repeat(200)}\n`).issues[0].length, 64, 'a long one is cut to a line');
});

test('a brief’s heading gives what the review is of, and its text names whose work it is', () => {
  assert.equal(briefTitle('# 审查任务书（第 1 轮）：#1202 打码后当天时间线只显示打码后的文字（origin/main → 3e03bc7ca）\n'), '#1202 打码后当天时间线只显示打码后的文字');
  assert.equal(briefTitle('# 审查任务书：#1154 第三步（第 2 轮，代码审查）\n'), '#1154 第三步');
  assert.equal(briefTitle('# 审查任务书（第 1 轮）：办公室汉化和录屏演示模式（feat/office-zh）\n'), '办公室汉化和录屏演示模式');
  assert.equal(briefTitle('# 审查任务书：把（旧）名字改成新名字\n'), '把（旧）名字改成新名字', 'a bracket that is part of the title stays');
  assert.equal(briefTitle('# 独立审查：共用 target 150 GB 安全等价交付（第 2 轮）\n'), '共用 target 150 GB 安全等价交付');
  assert.equal(briefTitle('# 审查任务书\n\n正文'), undefined, 'a heading that only says it is a brief gives no title');
  assert.equal(briefTitle('没有标题的任务书'), undefined);
  const brief = '【背景】开发按 `开发任务书-办公室汉化.md`、`开发任务书-办公室汉化-补充.md`（都在 `/Users/x/任务/调度接入/`）交付，交付报告 `交付报告-办公室汉化.md`。上一轮见 `审查报告-办公室汉化-第1轮.md` 和 `退修任务书-办公室汉化-第1轮.md`。';
  assert.deepEqual(namedBriefs(brief), ['开发任务书-办公室汉化.md', '开发任务书-办公室汉化-补充.md', '退修任务书-办公室汉化-第1轮.md']);
});

// ---- The room itself, over a made-up dispatcher's folders --------------------------------------------

const MINUTE = 60_000;

/** A dispatcher's state in a temp folder: a manager's task folder for project `acme`, its book and its notices. */
function fixture(t: { after(fn: () => void): void }) {
  const home = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'meeting-room-')));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const root = path.join(home, 'managers');
  const dir = path.join(root, 'acme', '任务', '时间线右键菜单');
  mkdirSync(dir, { recursive: true });
  const book = path.join(home, 'watch.json');
  const inbox = path.join(home, 'inbox.jsonl');
  writeFileSync(book, '{}');
  writeFileSync(inbox, '');
  // A few days back, so that everything the tests write is in the past however far they move the clock on.
  let now = Date.now() - 4 * 24 * 3600_000;
  const clock = { at: () => now, pass: (ms: number) => (now += ms) };
  /** Writes a task file as of the clock's time. */
  const write = (name: string, text: string, folder = dir) => {
    const file = path.join(folder, name);
    writeFileSync(file, text);
    utimesSync(file, now / 1000, now / 1000);
    return file;
  };
  const registered: Record<string, unknown> = {};
  const notices: string[] = [];
  /** The dispatcher sends `name` (in `pane`) a brief: it is in the book until it finishes. */
  const register = (name: string, pane: string, taskfile: string, session = `s-${name}`) => {
    registered[name] = { name, pane_id: pane, session_id: session, taskfile, notify_target: 'wM:p1' };
    writeFileSync(book, JSON.stringify(registered));
  };
  /** `name` finished: out of the book, and a notice in the log. */
  const finish = (name: string) => {
    const r = registered[name] as { pane_id: string; taskfile: string; notify_target: string };
    delete registered[name];
    writeFileSync(book, JSON.stringify(registered));
    notices.push(JSON.stringify({ ts: new Date(now).toISOString(), name, kind: 'done', pane_id: r.pane_id, taskfile: r.taskfile, notify_target: r.notify_target }));
    writeFileSync(inbox, notices.join('\n') + '\n');
  };
  const agents: (HerdrAgent & { status: 'working' | 'idle' | 'done' })[] = [];
  const pane = (name: string, paneId: string, status: 'working' | 'idle' | 'done' = 'working', floor = 'floor-acme') => {
    agents.push({ name, pane_id: paneId, workspace_id: paneId.split(':')[0], agent_session: { value: `s-${name}` }, status, cwd: floor } as never);
  };
  const floors = [{ id: 'herdr-all', def: { name: '大厅' } }, { id: 'floor-acme', def: { name: 'acme' } }];
  const room = new MeetingRoom({ book, inbox, roots: [root], now: clock.at });
  /** Looks again right now (not when the folders are next due), and gives what the page would get. */
  const look = async (r: MeetingRoom = room): Promise<Extract<RoomState, { on: true }>> => {
    (r as unknown as { scannedAt: number }).scannedAt = 0;
    await r.update(agents, agents.map((a) => ({ paneId: a.pane_id, project: a.cwd!, info: { id: `h-${a.name}`, name: a.name!, topic: undefined, status: a.status === 'working' ? 'working' : a.status } })), floors);
    const s = r.state();
    assert.ok('on' in s && s.on);
    return s;
  };
  return { home, root, dir, book, inbox, clock, write, register, finish, agents, pane, floors, room, look };
}

const only = (s: Extract<RoomState, { on: true }>): RoomMeeting => {
  assert.equal(s.meetings.length, 1);
  return s.meetings[0];
};
const chairs = (m: RoomMeeting) => Object.fromEntries(m.seats.map((s) => [s.workerId, s.chair ?? null]));

test('a task’s developer and its reviewer sit together, and the room follows the review round by round', async (t) => {
  const f = fixture(t);
  // The manager (itself a pane on the floor) sends a developer out. Developing isn't a meeting.
  f.pane('mgr-acme', 'wM:p1', 'idle');
  f.pane('s1254-dev-codex', 'wA:p1');
  f.register('s1254-dev-codex', 'wA:p1', f.write('开发任务书-1254.md', '# 开发任务书：#1254\n'));
  assert.equal((await f.look()).meetings.length, 0, 'a task with no review yet is not in the meeting room');

  // The developer finishes: the book drops it. Then the reviewer is sent out, its brief naming the developer's.
  f.clock.pass(20 * MINUTE);
  f.finish('s1254-dev-codex');
  f.agents[1].status = 'done';
  f.clock.pass(MINUTE);
  f.pane('s1254-review-codex', 'wA:p2');
  f.register('s1254-review-codex', 'wA:p2', f.write('审查任务书-1254-第1轮.md', '# 审查任务书：#1254 时间线右键菜单改用系统原生菜单（第 1 轮）\n\n开发按 `开发任务书-1254.md` 交付。\n'));
  let s = await f.look();
  let m = only(s);
  assert.equal(m.title, '#1254 时间线右键菜单改用系统原生菜单');
  assert.equal(m.task, '时间线右键菜单');
  assert.deepEqual([m.phase, m.round, m.live, m.floor], ['reviewing', 1, true, 'floor-acme']);
  assert.deepEqual(chairs(m), { 'h-s1254-review-codex': 'review-1', 'h-s1254-dev-codex': null, 'h-mgr-acme': null }, 'only the reviewer sits down, at the review desk; the developer and whoever sent them stay at their desks');
  assert.deepEqual(m.seats.map((x) => x.role), ['review', 'dev', 'host']);
  assert.deepEqual(s.tables, { 'floor-acme': m.id });

  // The report comes in: failed, with what blocks delivery. They stay at the table for a while.
  f.clock.pass(12 * MINUTE);
  f.write('审查报告-1254-第1轮.md', '结论：不通过\n\n## 阻塞问题\n\n1. 右键菜单在全屏下不出现。\n');
  f.finish('s1254-review-codex');
  f.agents[2].status = 'done';
  m = only((s = await f.look()));
  assert.deepEqual([m.phase, m.live, m.rounds[0].verdict, m.rounds[0].issues, m.rounds[0].issueCount], ['failed', true, 'fail', ['右键菜单在全屏下不出现'], 1]);
  assert.equal(chairs(m)['h-s1254-review-codex'], 'review-1', 'a reviewer that has finished is still told from the notices');
  f.clock.pass(VERDICT_LINGER + MINUTE);
  m = only((s = await f.look()));
  assert.deepEqual([m.phase, m.live, s.tables], ['failed', false, {}], 'the meeting breaks up a while after its verdict: nobody keeps a chair');
  assert.ok(m.seats.every((x) => !x.chair));

  // Sent back to be put right: the desk is the review's again, but the one sent back works at its own desk.
  f.pane('s1254-rework1-codex', 'wA:p3');
  f.register('s1254-rework1-codex', 'wA:p3', f.write('退修任务书-1254-第1轮.md', '# 退修任务书（第 1 轮）\n'));
  m = only((s = await f.look()));
  assert.deepEqual([m.phase, m.live, m.rounds[0].rework], ['rework', true, true]);
  assert.equal(chairs(m)['h-s1254-rework1-codex'], null);
  assert.equal(chairs(m)['h-s1254-review-codex'], 'review-1');

  // Round two is written but its reviewer hasn't been sent out: waiting, not under review.
  f.clock.pass(30 * MINUTE);
  f.finish('s1254-rework1-codex');
  const brief2 = f.write('审查任务书-1254-第2轮.md', '# 审查任务书：#1254 时间线右键菜单改用系统原生菜单（第 2 轮）\n\n见 `退修任务书-1254-第1轮.md`。\n');
  m = only(await f.look());
  assert.deepEqual([m.phase, m.round, m.live], ['pending', 2, false]);
  f.pane('s1254-review2-codex', 'wA:p4');
  f.register('s1254-review2-codex', 'wA:p4', brief2);
  m = only(await f.look());
  assert.deepEqual([m.phase, m.live], ['reviewing', true]);
  assert.deepEqual([chairs(m)['h-s1254-review2-codex'], chairs(m)['h-s1254-review-codex']], ['review-1', 'review-2'], 'the latest round’s reviewer first');

  // Passed. What a passing report lists under the same headings are its checks, not problems.
  f.clock.pass(10 * MINUTE);
  f.write('审查报告-1254-第2轮.md', '# 第 2 轮\n\n结论：**PASS／通过**。\n\n## Spec\n\n1. 全屏下菜单出现：已验证。\n');
  m = only(await f.look());
  assert.deepEqual([m.phase, m.rounds.map((r) => r.verdict), m.rounds[1].issues], ['passed', ['fail', 'pass'], []]);
  assert.deepEqual(
    m.files.map((x) => [x.kind, x.name, x.round ?? 0]),
    [
      ['task', '开发任务书-1254.md', 0],
      ['brief', '审查任务书-1254-第1轮.md', 1],
      ['report', '审查报告-1254-第1轮.md', 1],
      ['rework', '退修任务书-1254-第1轮.md', 1],
      ['brief', '审查任务书-1254-第2轮.md', 2],
      ['report', '审查报告-1254-第2轮.md', 2],
    ],
  );

  // Every pane closed: still listed for the day, on the floor of the project whose manager's folder it is in; then not at all.
  f.agents.length = 0;
  f.clock.pass(2 * 3600_000);
  m = only(await f.look());
  assert.deepEqual([m.seats.length, m.floor, m.live], [0, 'floor-acme', false]);
  f.clock.pass(23 * 3600_000);
  assert.equal((await f.look()).meetings.length, 0, 'a review over for more than a day, with nobody left, is gone from the room');
});

test('one meeting has a floor’s table at a time, and keeps it while it is live', async (t) => {
  const f = fixture(t);
  const send = (n: number, ws: string) => {
    f.pane(`s${n}-dev-codex`, `${ws}:p1`, 'done');
    f.register(`s${n}-dev-codex`, `${ws}:p1`, f.write(`开发任务书-${n}.md`, `# ${n}\n`));
    f.finish(`s${n}-dev-codex`);
    f.pane(`s${n}-review-codex`, `${ws}:p2`);
    f.register(`s${n}-review-codex`, `${ws}:p2`, f.write(`审查任务书-${n}-第1轮.md`, `# 审查任务书：#${n}（第 1 轮）\n开发按 \`开发任务书-${n}.md\` 交付。\n`));
  };
  send(1, 'wA');
  const first = (await f.look()).tables['floor-acme'];
  f.clock.pass(5 * MINUTE);
  send(2, 'wB');
  let s = await f.look();
  assert.equal(s.meetings.length, 2);
  assert.equal(s.tables['floor-acme'], first, 'a later review does not take the table from the one that has it');
  assert.deepEqual(s.meetings.map((m) => [m.live, m.seats.some((x) => x.chair)]), [[true, true], [true, false]], 'the one at the table is listed first, and only its people have chairs');
  // The first one's verdict comes in and its while runs out: the table goes to the other.
  f.write('审查报告-1-第1轮.md', '结论：通过\n');
  f.clock.pass(VERDICT_LINGER + MINUTE);
  s = await f.look();
  assert.notEqual(s.tables['floor-acme'], first);
  assert.equal(s.meetings[0].title, '#2');
});

test('a pane belongs to the review its own brief is for, not to its neighbour’s', async (t) => {
  const f = fixture(t);
  // Two items in one folder, the developers' briefs named differently from the reviews (as managers do).
  f.pane('core-dev-codex', 'wA:p1', 'done');
  f.register('core-dev-codex', 'wA:p1', f.write('开发任务书-第1项-通用核心.md', '# 核心\n'));
  f.finish('core-dev-codex');
  f.pane('board-dev-codex', 'wB:p1', 'done');
  f.register('board-dev-codex', 'wB:p1', f.write('开发任务书-第3项-看板.md', '# 看板\n'));
  f.finish('board-dev-codex');
  // The core's review names nothing, but its reviewer is opened in the developer's workspace (wA).
  f.pane('core-review-codex', 'wA:p2');
  f.register('core-review-codex', 'wA:p2', f.write('审查任务书-第1项核心-第1轮.md', '# 审查任务书（第 1 轮）：调度第 1 项通用核心（main 87937a3 → 7583554）\n'));
  // The board's review, in a workspace of its own, names the developer's brief.
  f.pane('board-review-codex', 'wC:p1');
  f.register('board-review-codex', 'wC:p1', f.write('审查任务书-第3项看板-第1轮.md', '# 审查任务书（第 1 轮）：调度第 3 项看板（a → b）\n开发按 `开发任务书-第3项-看板.md` 交付。\n'));
  const s = await f.look();
  const who = Object.fromEntries(s.meetings.map((m) => [m.title, m.seats.filter((x) => x.role !== 'host').map((x) => x.workerId).sort()]));
  assert.deepEqual(who, { '调度第 1 项通用核心': ['h-core-dev-codex', 'h-core-review-codex'], '调度第 3 项看板': ['h-board-dev-codex', 'h-board-review-codex'] });
  // A new session in the developer's pane is somebody else: nothing of the old task goes with it.
  f.agents[1].agent_session = { value: 'another-session' };
  f.register('board-dev-codex', 'wB:p1', path.join(f.home, 'elsewhere.md'), 's-board-dev-codex');
  const after = (await f.look()).meetings.find((m) => m.title === '调度第 3 项看板')!;
  assert.deepEqual(after.seats.map((x) => x.workerId), ['h-board-review-codex']);
});

test('a moment that is over can be shown again: files written after it are not there yet', async (t) => {
  const f = fixture(t);
  f.pane('zh-dev-codex', 'wA:p1', 'idle');
  f.register('zh-dev-codex', 'wA:p1', f.write('开发任务书-办公室汉化.md', '# 汉化\n'));
  f.finish('zh-dev-codex');
  f.clock.pass(10 * MINUTE);
  f.pane('zh-review1-codex', 'wA:p2', 'idle');
  f.register('zh-review1-codex', 'wA:p2', f.write('审查任务书-办公室汉化-第1轮.md', '# 审查任务书（第 1 轮）：办公室汉化\n开发按 `开发任务书-办公室汉化.md` 交付。\n'));
  const during = f.clock.at() + 5 * MINUTE;
  f.clock.pass(11 * MINUTE);
  f.write('审查报告-办公室汉化-第1轮.md', '结论：不通过\n');
  f.finish('zh-review1-codex');
  f.clock.pass(26 * 3600_000);
  const today = only(await f.look());
  assert.deepEqual([today.phase, today.live], ['failed', false], 'a day on, the two are back at their desks');
  const replay = new MeetingRoom({ book: f.book, inbox: f.inbox, roots: [f.root], asOf: during, now: f.clock.at });
  const then = await f.look(replay);
  assert.deepEqual([then.replay, then.now], [true, during]);
  const m = only(then);
  assert.deepEqual([m.phase, m.live, m.rounds[0].reportAt], ['reviewing', true, undefined]);
  assert.deepEqual(chairs(m), { 'h-zh-review1-codex': 'review-1', 'h-zh-dev-codex': null });
});

test('the room is off until its folders and a way to tell the panes apart are both named', () => {
  assert.deepEqual(new MeetingRoom().state(), { on: false });
  assert.equal(new MeetingRoom({ roots: ['/tmp/tasks'] }).on, false, 'folders alone do not say who was sent what');
  assert.equal(new MeetingRoom({ book: '/tmp/book.json' }).on, false);
  assert.equal(new MeetingRoom({ roots: ['/tmp/tasks'], inbox: '/tmp/inbox.jsonl' }).on, true);
});

test('the room opens only the files of the reviews it lists, never by a path and never through a link', async (t) => {
  const f = fixture(t);
  writeFileSync(path.join(f.home, 'secret.md'), 'secret');
  f.pane('s9-review-codex', 'wA:p1');
  f.register('s9-review-codex', 'wA:p1', f.write('审查任务书-第1轮.md', '# 审查任务书（第 1 轮）：某项改动\n'));
  f.write('审查报告-第1轮.md', '结论：通过\n正文\n');
  f.write('私人笔记.md', '不属于这场审查');
  const m = only(await f.look());
  const token = (name: string) => m.files.find((x) => x.name === name)?.token;
  assert.deepEqual(m.files.map((x) => x.name), ['审查任务书-第1轮.md', '审查报告-第1轮.md'], 'a file that is not the review’s is not offered');
  assert.deepEqual(await f.room.document(token('审查报告-第1轮.md')!), { text: '结论：通过\n正文\n', name: '审查报告-第1轮.md' });
  for (const bad of ['', '../secret.md', path.join(f.home, 'secret.md'), '私人笔记.md', 'a'.repeat(24)]) assert.deepEqual(await f.room.document(bad), { error: 'stale' }, bad);
  // The report replaced by a link to a file outside the roots: refused, and it is no longer a report of this review.
  rmSync(path.join(f.dir, '审查报告-第1轮.md'));
  assert.deepEqual(await f.room.document(token('审查报告-第1轮.md')!), { error: 'missing' });
  symlinkSync(path.join(f.home, 'secret.md'), path.join(f.dir, '审查报告-第1轮.md'));
  assert.deepEqual(await f.room.document(token('审查报告-第1轮.md')!), { error: 'unavailable' });
  const linked = only(await f.look());
  assert.deepEqual([linked.phase, linked.files.map((x) => x.name)], ['reviewing', ['审查任务书-第1轮.md']], 'a linked report is not read for a verdict either');
  // A brief the book says is outside the roots puts nobody in the room.
  f.pane('outside-review-codex', 'wB:p1');
  f.register('outside-review-codex', 'wB:p1', path.join(f.home, '审查任务书-第1轮.md'));
  writeFileSync(path.join(f.home, '审查任务书-第1轮.md'), '# 审查任务书：根目录之外\n');
  assert.equal((await f.look()).meetings.length, 1);
  // A task folder that is itself a link is not looked in (the clock moves on, so the roots are walked again).
  const elsewhere = path.join(f.home, 'elsewhere');
  mkdirSync(elsewhere);
  f.write('审查任务书-第1轮.md', '# 审查任务书：链接进来的目录\n', elsewhere);
  symlinkSync(elsewhere, path.join(f.root, 'acme', '任务', '链接目录'));
  mkdirSync(path.join(f.root, 'acme', '任务', '真目录'));
  f.write('审查任务书-第1轮.md', '# 审查任务书：真目录\n', path.join(f.root, 'acme', '任务', '真目录'));
  f.clock.pass(MINUTE);
  assert.deepEqual((await f.look()).meetings.map((x) => x.title).sort(), ['某项改动', '真目录'], 'a real folder that turned up is looked in, the linked one is not');
  // A file too long for the window is cut, and says so.
  rmSync(path.join(f.dir, '审查报告-第1轮.md'));
  f.write('审查报告-第1轮.md', `结论：通过\n${'长'.repeat(120_000)}`);
  const long = await f.room.document((await f.look()).meetings.find((x) => x.title === '某项改动')!.files.find((x) => x.name === '审查报告-第1轮.md')!.token);
  assert.ok('text' in long && long.truncated && long.text.length < 120_000);
});

test('the page is told when nothing has changed', async (t) => {
  const f = fixture(t);
  f.pane('s9-review-codex', 'wA:p1');
  f.register('s9-review-codex', 'wA:p1', f.write('审查任务书-第1轮.md', '# 审查任务书（第 1 轮）：某项改动\n'));
  const s = await f.look();
  assert.deepEqual(f.room.state(s.v), { same: true });
  f.clock.pass(MINUTE);
  assert.equal((await f.look()).v, s.v, 'the clock moving on is not a change');
  f.agents[0].status = 'done';
  assert.notEqual((await f.look()).v, s.v, 'someone at the table finishing is');
});

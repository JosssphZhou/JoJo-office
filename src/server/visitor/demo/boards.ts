// What the demo floors' boards show: the three board robots' lists, the whiteboard's work items, the
// brief and handoff a staff card opens, and the files of a review the meeting room opens. All of it is
// made from the demo's own tasks (demo/director.ts); the real office reads these from GitHub, Linear
// and files on its machine (server/boardbots/, server/linear/, server/herdr/deliverables.ts,
// server/herdr/meeting-room.ts), which the visitor server never loads.
import type { BotAnswer, BotIssue, BotKind, BotPull, BotTask } from '../../../shared/boardbots.js';
import { COLUMN_LABELS, COLUMN_LIMIT, type LinearBoard, type LinearCard } from '../../../shared/linear.js';
import type { RoomDocReply } from '../../../shared/meeting-room.js';
import type { StaffDoc, StaffDocReply } from '../../../shared/protocol/herdr.js';
import type { Lang } from '../lang.js';
import { LOBBY_ID, type CastMember, type DemoFloor } from './cast.js';
import { nameIn, type Director, type TaskRun } from './director.js';
import { fileName, type Round } from './reviews.js';
import { TASKS, branchOf, hasPr, type TaskDef } from './tasks.js';

/** A task's work item, the same every time: AUR-307 is the seventh task on the aurora-notes list. */
export const issueOf = (floor: DemoFloor, task: TaskDef): string => `${floor.key}-${301 + TASKS[floor.id].indexOf(task)}`;

const iso = (ms: number) => new Date(ms).toISOString();

const PR_PREFIX: Record<string, [zh: string, en: string]> = {
  fix: ['修复：', 'fix: '],
  feat: ['新增：', 'feat: '],
  perf: ['优化：', 'perf: '],
  refactor: ['重构：', 'refactor: '],
  test: ['测试：', 'test: '],
  docs: ['文档：', 'docs: '],
};

/** A pull request's title, as the project writes them. */
function prTitle(run: TaskRun, lang: Lang): string {
  const prefix = PR_PREFIX[run.task.kind];
  const title = run.task.title[lang];
  if (!prefix) return title;
  // The Chinese titles start with their own verb (修复…, 新增…), which the prefix already says.
  return lang === 'zh' ? prefix[0] + title.replace(/^(修复|新增|优化|重构|补|更新|统一)/, '') : prefix[1] + title[0].toLowerCase() + title.slice(1);
}

/** What one of a floor's board robots lists. Nothing in it opens a page: the rows have no address. */
export function botBoard(director: Director, floorId: string, kind: BotKind, lang: Lang, now: number): BotAnswer | undefined {
  const b = director.board(floorId);
  if (!b) return undefined;
  const { floor, current, upcoming } = b;
  if (kind === 'pulls') {
    const rows: BotPull[] = current
      .filter((r) => r.pr)
      .sort((x, y) => (y.handedAt ?? y.startedAt) - (x.handedAt ?? x.startedAt))
      .map((r) => ({ number: r.pr!, title: prTitle(r, lang), author: nameIn(r.member.name, lang), branch: branchOf(r.task), draft: !r.handedAt, checks: r.handedAt ? 'pass' : 'pending', updatedAt: iso(r.handedAt ?? r.startedAt), url: '' }));
    return { state: 'ok', source: 'github', from: `demo/${floor.name}`, rows, readAt: now };
  }
  if (kind === 'issues') {
    const rows: BotIssue[] = [
      ...current.map((r, i): BotIssue => ({ id: issueOf(floor, r.task), title: r.task.title[lang], url: '', updatedAt: iso(r.startedAt), doing: true, ...(i < 2 ? { today: true } : {}) })),
      ...upcoming.slice(0, 8).map((t, i): BotIssue => ({ id: issueOf(floor, t), title: t.title[lang], url: '', updatedAt: iso(now - (i + 2) * 3_600_000) })),
    ];
    return { state: 'ok', source: 'linear', from: floor.id === LOBBY_ID ? (lang === 'zh' ? '办公室' : 'Office') : floor.name, rows, readAt: now };
  }
  const rows: BotTask[] = [...current, ...b.past.slice(0, 4)].map((r) => ({ workerId: r.member.id, worker: nameIn(r.member.name, lang), name: r.task.title[lang], stage: r.stage, startedAt: r.startedAt }));
  return { state: 'ok', source: 'dispatch', rows, readAt: now };
}

/** What a floor's whiteboard shows: its work items in three columns, the way the real office draws a Linear project. */
export function linearBoard(director: Director, floorId: string, lang: Lang, now: number): LinearBoard | undefined {
  const b = director.board(floorId);
  if (!b) return undefined;
  const { floor, current, past, upcoming } = b;
  const card = (t: TaskDef): LinearCard => ({ identifier: issueOf(floor, t), title: t.title[lang], url: '' });
  const column = (key: 'todo' | 'doing' | 'done', tasks: TaskDef[]) => ({ key, label: COLUMN_LABELS[key], total: tasks.length, cards: tasks.slice(0, COLUMN_LIMIT).map(card) });
  return {
    kind: floor.id === LOBBY_ID ? 'today' : 'project',
    title: floor.name,
    url: '',
    columns: [column('todo', upcoming), column('doing', current.map((r) => r.task)), column('done', past.map((r) => r.task))],
    note: lang === 'zh' ? '演示数据' : 'Demo data',
    readAt: now,
  };
}

const minutes = (ms: number) => Math.max(1, Math.round(ms / 60_000));

/** The brief a demo task was dispatched with, as the real office's task briefs are laid out. */
function brief(run: TaskRun, lang: Lang): string {
  const { task, floor } = run;
  const code = hasPr(task);
  const check = code ? `npm test -- ${task.area}` : '';
  return lang === 'zh'
    ? [
        `# ${task.title.zh}`,
        '',
        '（演示任务书：内容是示例，不来自真实项目）',
        '',
        '## 背景',
        `${floor.name} 的条目 ${issueOf(floor, task)}。由调度分配给 ${nameIn(run.member.name, 'zh')}，模型 ${run.member.model}。`,
        '',
        '## 要做的事',
        code ? `1. 在 src/${task.area}/ 里完成改动，分支 ${branchOf(task)}` : `1. 把结论写进 ${task.area}/${task.slug}.md`,
        code ? '2. 补一条能在旧代码上失败的测试' : '2. 每一项写明结束标准',
        '3. 把改动说明和验证结果写进交回文件',
        '',
        '## 验收',
        code ? `- ${check} 通过\n- 类型检查和构建通过` : '- 清单里每一项都有负责人和结束标准',
        '',
      ].join('\n')
    : [
        `# ${task.title.en}`,
        '',
        '(Demo brief: the content is an example, not from a real project)',
        '',
        '## Background',
        `Item ${issueOf(floor, task)} of ${floor.id === LOBBY_ID ? 'the office' : floor.name}. Dispatched to ${nameIn(run.member.name, 'en')} on ${run.member.model}.`,
        '',
        '## What to do',
        code ? `1. Make the change in src/${task.area}/, on branch ${branchOf(task)}` : `1. Write the outcome in ${task.area}/${task.slug}.md`,
        code ? '2. Add a test that fails on the old code' : '2. Say what done means for each item',
        '3. Write what changed and how it was checked in the handoff file',
        '',
        '## Acceptance',
        code ? `- ${check} passes\n- Typecheck and build pass` : '- Every item on the list has an owner and a definition of done',
        '',
      ].join('\n');
}

function handoff(run: TaskRun, lang: Lang): string {
  const { task, floor } = run;
  const code = hasPr(task);
  const took = minutes((run.handedAt ?? run.startedAt) - run.startedAt);
  return lang === 'zh'
    ? [
        '状态：已交回',
        '',
        '（演示交回：内容是示例，不来自真实项目）',
        '',
        `任务：${task.title.zh}（${issueOf(floor, task)}），用时 ${took} 分钟。`,
        code ? `分支 ${branchOf(task)}，拉取请求 #${run.pr ?? ''}。` : `结论在 ${task.area}/${task.slug}.md。`,
        '',
        '## 改动',
        code ? `- src/${task.area}/ 里的主体逻辑\n- tests/${task.slug}.test.ts 新增回归测试` : '- 按紧急程度排了顺序\n- 每一项补上了结束标准',
        '',
        '## 验证',
        code ? `- npm test -- ${task.area}：通过\n- 类型检查和构建：通过` : '- 对照各层的未完事项逐条核对过',
        '',
      ].join('\n')
    : [
        'Status: handed back',
        '',
        '(Demo handoff: the content is an example, not from a real project)',
        '',
        `Task: ${task.title.en} (${issueOf(floor, task)}), ${took} min.`,
        code ? `Branch ${branchOf(task)}, pull request #${run.pr ?? ''}.` : `The outcome is in ${task.area}/${task.slug}.md.`,
        '',
        '## Changes',
        code ? `- The main logic in src/${task.area}/\n- A new regression test in tests/${task.slug}.test.ts` : '- Sorted by urgency\n- Every item says what done means',
        '',
        '## Checks',
        code ? `- npm test -- ${task.area}: passes\n- Typecheck and build: pass` : "- Checked against each floor's open items",
        '',
      ].join('\n');
}

/** The brief a reviewer is sent for a round of a change's review. */
function reviewBrief(of: TaskRun, round: number, reviewer: CastMember | undefined, lang: Lang): string {
  const { task, floor } = of;
  return lang === 'zh'
    ? [
        `# 审查任务书（第 ${round} 轮）`,
        '',
        '（演示审查任务书：内容是示例，不来自真实项目）',
        '',
        `审查对象：${task.title.zh}（${issueOf(floor, task)}），分支 ${branchOf(task)}，拉取请求 #${of.pr ?? ''}。`,
        `开发：${nameIn(of.member.name, 'zh')}。${reviewer ? `审查：${reviewer.name}，模型 ${reviewer.model}。` : ''}`,
        ...(round > 1 ? ['', '上一轮不通过，开发已经退修。这一轮先核对上一轮列出的问题，再看其余改动。'] : []),
        '',
        '## 审两项',
        '1. 代码质量：改动是否正确，有没有漏掉的边界情况，测试能不能守住这次改动',
        '2. 是否符合任务书：逐条对照验收标准，改动有没有超出范围',
        '',
        '## 交回',
        '把结论写进审查报告：通过或不通过。挡住交付的问题逐条列出，每条写明在哪个文件、怎么复现。',
        '',
      ].join('\n')
    : [
        `# Review brief (round ${round})`,
        '',
        '(Demo review brief: the content is an example, not from a real project)',
        '',
        `Under review: ${task.title.en} (${issueOf(floor, task)}), branch ${branchOf(task)}, pull request #${of.pr ?? ''}.`,
        `Developer: ${nameIn(of.member.name, 'en')}.${reviewer ? ` Reviewer: ${reviewer.name} on ${reviewer.model}.` : ''}`,
        ...(round > 1 ? ['', "The last round failed and the developer has reworked the change. Check last round's problems first, then the rest of the change."] : []),
        '',
        '## Review two things',
        '1. Code quality: is the change correct, is an edge case missed, do the tests guard this change',
        '2. The brief: check each acceptance point, and whether the change stays in scope',
        '',
        '## Handing back',
        'Write the verdict in the review report: pass or fail. List each problem that blocks delivery, with the file it is in and how to reproduce it.',
        '',
      ].join('\n');
}

/** The report a round of review came back with. */
function reviewReport(of: TaskRun, round: Round, lang: Lang): string {
  const { task } = of;
  const pass = round.outcome === 'pass';
  return lang === 'zh'
    ? [
        `# 审查报告（第 ${round.n} 轮）`,
        '',
        '（演示审查报告：内容是示例，不来自真实项目）',
        '',
        `结论：${pass ? '通过' : '不通过'}`,
        '',
        '## 挡住交付的问题',
        ...(round.issues.length ? round.issues.map((w, i) => `${i + 1}. ${w.zh}`) : ['没有。']),
        '',
        '## 核对过的项目',
        `- npm test -- ${task.area}：通过`,
        '- 逐条对照了任务书的验收标准',
        `- 改动范围：src/${task.area}/ 和它的测试`,
        '',
      ].join('\n')
    : [
        `# Review report (round ${round.n})`,
        '',
        '(Demo review report: the content is an example, not from a real project)',
        '',
        `Verdict: ${pass ? 'pass' : 'fail'}`,
        '',
        '## Problems that block delivery',
        ...(round.issues.length ? round.issues.map((w, i) => `${i + 1}. ${w.en}`) : ['None.']),
        '',
        '## What was checked',
        `- npm test -- ${task.area}: passes`,
        "- Each acceptance point of the brief",
        `- Scope of the change: src/${task.area}/ and its tests`,
        '',
      ].join('\n');
}

/** The brief a developer is sent back with after a failed round. */
function reworkBrief(of: TaskRun, round: Round, lang: Lang): string {
  const { task } = of;
  return lang === 'zh'
    ? [
        `# 退修任务书（第 ${round.n} 轮）`,
        '',
        '（演示退修任务书：内容是示例，不来自真实项目）',
        '',
        `「${task.title.zh}」第 ${round.n} 轮审查不通过。按下面的问题修改，改完重新交回。`,
        '',
        ...round.issues.map((w, i) => `${i + 1}. ${w.zh}`),
        '',
        '## 交回',
        '在交回文件里逐条写明怎么改的，并重新运行测试。',
        '',
      ].join('\n')
    : [
        `# Rework brief (round ${round.n})`,
        '',
        '(Demo rework brief: the content is an example, not from a real project)',
        '',
        `Round ${round.n} of the review of "${task.title.en}" failed. Fix the problems below and hand back again.`,
        '',
        ...round.issues.map((w, i) => `${i + 1}. ${w.en}`),
        '',
        '## Handing back',
        'Say in the handoff file how each point was fixed, and run the tests again.',
        '',
      ].join('\n');
}

/** The text of one of a demo task's two files, written here from the task: no file is read. */
export function staffDoc(director: Director, workerId: string, token: string, which: StaffDoc, lang: Lang): StaffDocReply {
  const run = director.runOf(workerId, token);
  if (!run) return { error: 'stale' };
  if (which === 'handoff' && !run.handedAt) return { error: 'missing' };
  // A reviewer's two files are the brief it was sent and the report it wrote.
  if (run.review) {
    const round = director.roundOf(run.review.of, run.review.round);
    if (!round) return { error: 'stale' };
    return { text: which === 'task' ? reviewBrief(run.review.of, round.n, run.member, lang) : reviewReport(run.review.of, round, lang) };
  }
  return { text: which === 'task' ? brief(run, lang) : handoff(run, lang) };
}

/** The text of one of a review's files, by the token the room gave with it. Written here from the review: no file is read. */
export function roomDoc(director: Director, token: string, lang: Lang): RoomDocReply {
  const file = director.roomFile(token);
  if (!file) return { error: 'stale' };
  const { review, kind, reviewer } = file;
  const run = review.run;
  const round = review.rounds.find((r) => r.n === file.round);
  const name = fileName(kind, file.round, lang);
  if (kind === 'task') return { text: brief(run, lang), name };
  if (kind === 'handoff') return { text: handoff(run, lang), name };
  if (!round) return { error: 'stale' };
  return { text: kind === 'brief' ? reviewBrief(run, round.n, reviewer, lang) : kind === 'report' ? reviewReport(run, round, lang) : reworkBrief(run, round, lang), name };
}

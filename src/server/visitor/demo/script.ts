// What a demo employee does on a task, beat by beat: what its terminal prints, how long each step
// takes, and when it raises its hand, hands back, is reviewed and merges; and what a reviewer does
// with a change it is sent. The director (demo/director.ts) plays the beats; nothing here touches a
// clock or a socket.
import type { WorkerAction, WorkerStatus } from '../../../shared/protocol/workers.js';
import type { TaskStage } from '../../../shared/protocol/herdr.js';
import { words, type Words } from '../lang.js';
import type { CastMember, DemoFloor } from './cast.js';
import { hasPr, type Question, type TaskDef } from './tasks.js';
import type { Line, Seg, TermLine } from './terminal.js';

/** A step of a task: after `wait` ms it prints its lines and changes what the employee is doing. */
export interface Beat {
  wait: number;
  lines?: TermLine[];
  status?: WorkerStatus;
  /** What it acts out at its desk (null: nothing in particular). */
  action?: WorkerAction | null;
  stage?: TaskStage;
  /** What happens in the office with this beat. */
  event?: 'dispatch' | 'ask' | 'answer' | 'tests-failed' | 'tests-passed' | 'handoff' | 'settle' | 'rework' | 'merge' | 'verdict';
  /** The line the office shows for what it's doing now (see WorkerInfo.activity). */
  activity?: Words;
}

export interface ScriptEnv {
  /** A number from 0 to 1. */
  rand(): number;
  /** Whether this employee should stop to ask now (the director keeps about one hand up on each floor). */
  wantsHand(): boolean;
  question(): Question;
  /** Whether its floor has a reviewer, who reads a change before it merges (demo/reviews.ts). */
  reviewed(): boolean;
  /** What the review of its latest handoff concluded, once the report is in. */
  verdict(): 'pass' | 'fail' | undefined;
  /** The problems that report lists. */
  issues(): Words[];
}

const same = (...segs: Seg[]): TermLine => ({ zh: segs, en: segs });
const BLANK: TermLine = same();

/** How each agent CLI prints its work. */
interface Voice {
  header(member: CastMember, floor: DemoFloor): TermLine;
  prompt(text: Words): TermLine;
  say(text: Words): TermLine;
  tool(verb: string, what: string): TermLine;
  result(text: Words, tone?: 'dim' | 'green' | 'red'): TermLine;
}

const say2 = (lead: Seg, w: Words): TermLine => ({ zh: [lead, [w.zh]], en: [lead, [w.en]] });

const CLAUDE: Voice = {
  header: (m, f) => same(['✻ ', 'orange'], ['Claude Code', 'bold'], [` · ${m.model} · ~/work/${f.id === 'herdr-all' ? 'office' : f.name}`, 'dim']),
  prompt: (t) => ({ zh: [['> ', 'dim'], [t.zh, 'bold']], en: [['> ', 'dim'], [t.en, 'bold']] }),
  say: (t) => say2(['● '], t),
  tool: (verb, what) => same(['● ', 'green'], [verb, 'bold'], [`(${what})`]),
  result: (t, tone = 'dim') => ({ zh: [['  ⎿ ', 'dim'], [t.zh, tone]], en: [['  ⎿ ', 'dim'], [t.en, tone]] }),
};

const CODEX_NAME: Record<string, string> = { codex: 'OpenAI Codex', pi: 'pi', grok: 'Grok Build' };
const CODEX_VERB: Record<string, string> = { Read: 'Read', Grep: 'Searched', Update: 'Edited', Bash: 'Ran', Write: 'Wrote' };
const CODEX: Voice = {
  header: (m, f) => same(['▌ ', 'cyan'], [CODEX_NAME[m.provider] ?? 'OpenAI Codex', 'bold'], [` · ${m.model} · ~/work/${f.id === 'herdr-all' ? 'office' : f.name}`, 'dim']),
  prompt: (t) => ({ zh: [['› ', 'cyan'], [t.zh, 'bold']], en: [['› ', 'cyan'], [t.en, 'bold']] }),
  say: (t) => say2(['• ', 'dim'], t),
  tool: (verb, what) => same(['• ', 'magenta'], [`${CODEX_VERB[verb] ?? verb} `, 'bold'], [what, 'cyan']),
  result: (t, tone = 'dim') => ({ zh: [['  └ ', 'dim'], [t.zh, tone]], en: [['  └ ', 'dim'], [t.en, tone]] }),
};

const STARTS = [
  words('先读任务书和相关代码', 'Reading the brief and the code around it'),
  words('先确认现状，再动手改', 'Checking how it works today before changing anything'),
  words('先把问题复现出来', 'Reproducing the problem first'),
  words('先看这块代码现在是怎么组织的', 'Looking at how this part is organized today'),
];
const FOUND = [
  words('找到原因了：有一种边界情况没有处理', "Found the cause: an edge case isn't handled"),
  words('原因是缓存没有及时失效', "The cause is a cache that isn't invalidated in time"),
  words('两处判断的先后顺序反了', 'Two checks run in the wrong order'),
  words('并发时后一次写入覆盖了前一次的状态', 'Under concurrency the later write overwrites the earlier state'),
  words('旧数据里有空值，这里没有判断', 'Old records hold empty values, and nothing checks for them here'),
];
const PLANS = [
  words('分三步：数据、界面、测试', 'Three steps: data, UI, tests'),
  words('先接通最小的一条路，再补边界情况', 'Wiring up the smallest path first, then the edge cases'),
  words('沿用现有组件，只加一个入口', 'Reusing the existing component and adding one entry point'),
  words('先写测试，再让它通过', 'Writing the test first, then making it pass'),
];
const EDITS = [
  words('主体逻辑改好了，接着补测试', 'The main logic is in. Adding tests next'),
  words('顺手合并了两处重复的判断', 'Merged two duplicated checks while here'),
  words('把这段拆成了单独的函数，方便测试', 'Pulled this part out into its own function so it can be tested'),
  words('加上了出错时的提示', 'Added a message for when it fails'),
  words('补上了空数据时的处理', 'Handled the empty case'),
];
const FIXES = [
  words('有一条用例没过，是我漏了空列表的情况', 'One test fails: I missed the empty-list case'),
  words('有一条用例没过，时间的比较少算了时区', 'One test fails: the time comparison ignores the time zone'),
  words('有一条用例没过，旧接口的字段名没有同步改', "One test fails: the old endpoint's field name wasn't updated"),
];
const LOBBY_STARTS = [
  words('先看各层的进展和未完事项', "Looking at each floor's progress and open items"),
  words('先读相关的交回文件', 'Reading the handoff files first'),
  words('先把现有的清单过一遍', 'Going through the current list first'),
];
const LOBBY_PLANS = [
  words('先列出要点，再逐条核对', 'Listing the points first, then checking each one'),
  words('有两项互相依赖，放在一起处理', 'Two items depend on each other, so they go together'),
  words('先处理影响最大的那一项', 'Starting with the item that matters most'),
  words('把还没有负责人的条目单独列出来', 'Putting the items nobody owns yet in a list of their own'),
];
const LOBBY_EDITS = [
  words('按紧急程度排了顺序', 'Sorted by urgency'),
  words('把依赖别的任务的条目标了出来', 'Marked the items that depend on other tasks'),
  words('补上了每一项的结束标准', 'Added what done means for each item'),
  words('合并了重复的两条', 'Merged two duplicates'),
];

/** Every beat of `member` doing `task`, start to finish. The director draws them one at a time, so a decision (whether to ask) is made when it's reached. */
export function* taskBeats(env: ScriptEnv, member: CastMember, floor: DemoFloor, task: TaskDef): Generator<Beat, void, void> {
  const v = member.style === 'claude' ? CLAUDE : CODEX;
  const int = (a: number, b: number) => Math.floor(a + env.rand() * (b - a + 1));
  const ms = (a: number, b: number) => Math.round((a + env.rand() * (b - a)) * 1000 * floor.slow);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(env.rand() * xs.length)];
  const code = hasPr(task);
  const leaf = task.slug.split('-').slice(-1)[0];
  const main = code ? `src/${task.area}/${leaf}.ts` : `${task.area}/${task.slug}.md`;
  const other = code ? `src/${task.area}/index.ts` : `handoffs/${task.slug}.md`;
  const spec = code ? `tests/${task.slug}.test.ts` : `plans/notes.md`;
  const doing = (zh: string, en: string) => words(zh, en);

  // The dispatcher hands it the task: the slot machine spins, and a clean screen starts with the brief.
  yield {
    wait: 0,
    event: 'dispatch',
    status: 'working',
    stage: 'working',
    action: 'read',
    activity: doing('读任务书', 'Reading the brief'),
    lines: [v.header(member, floor), BLANK, v.prompt(words(`按任务书完成：${task.title.zh}`, `Do the task in the brief: ${task.title.en}`)), BLANK],
  };
  yield { wait: ms(3, 6), lines: [v.say(pick(code ? STARTS : LOBBY_STARTS))] };
  const read = (file: string, a: number, b: number): TermLine[] => {
    const n = int(a, b);
    return [v.tool('Read', file), v.result(words(`读取 ${n} 行`, `Read ${n} lines`))];
  };
  yield { wait: ms(4, 8), lines: read(`docs/tasks/${task.slug}.md`, 28, 64) };
  for (const file of [main, other]) yield { wait: ms(12, 24), activity: doing(`读 ${file}`, `Reading ${file}`), lines: read(file, 60, 320) };
  if (code) {
    const [hits, files] = [int(4, 19), int(2, 6)];
    yield { wait: ms(8, 16), lines: [v.tool('Grep', `"${leaf}", src/`), v.result(words(`${hits} 处匹配，分布在 ${files} 个文件`, `${hits} matches in ${files} files`))] };
  }
  yield { wait: ms(10, 20), lines: [BLANK, v.say(pick(!code ? LOBBY_PLANS : task.kind === 'fix' ? FOUND : PLANS))] };

  /** It stops to ask, its hand up, until the boss answers: a minute or two (the real one is not always at the desk). */
  function* ask(): Generator<Beat, void, void> {
    const { ask, reply } = env.question();
    yield { wait: ms(6, 12), event: 'ask', status: 'needs_input', action: null, activity: ask, lines: [BLANK, v.say(ask), { zh: [['  等待回复', 'yellow']], en: [['  Waiting for a reply', 'yellow']] }] };
    yield { wait: ms(45, 110), event: 'answer', status: 'working', action: 'edit', activity: reply, lines: [BLANK, v.prompt(reply), BLANK] };
  }
  // Two places where a question comes up: once it has read the code, and half way through the changes.
  if (env.wantsHand()) yield* ask();

  const edits = int(5, 8);
  for (let i = 0; i < edits; i++) {
    const file = i === edits - 1 ? spec : i % 2 ? other : main;
    const diff = `+${int(3, 48)} -${int(0, 17)}`;
    yield { wait: ms(36, 76), action: 'edit', activity: doing(`改 ${file}`, `Editing ${file}`), lines: [v.tool('Update', file), v.result(words(diff, diff))] };
    if (i === 1 || i === edits - 2) yield { wait: ms(4, 9), lines: [v.say(pick(code ? EDITS : LOBBY_EDITS))] };
    if (i === 2 && env.wantsHand()) yield* ask();
  }

  if (code) {
    const total = int(18, 64);
    const cmd = `npm test -- ${task.area}`;
    yield { wait: ms(6, 12), action: 'test', activity: doing('运行测试', 'Running the tests'), lines: [BLANK, v.tool('Bash', cmd)] };
    if (env.rand() < 0.3) {
      const failed = int(1, 2);
      const summary = `Tests  ${failed} failed | ${total - failed} passed (${total})`;
      const patch = `+${int(2, 9)} -${int(1, 4)}`;
      yield { wait: ms(14, 28), event: 'tests-failed', action: 'failing', activity: doing(`${failed} 条用例没过`, `${failed} test${failed > 1 ? 's' : ''} failing`), lines: [v.result(words(summary, summary), 'red'), BLANK, v.say(pick(FIXES))] };
      yield { wait: ms(22, 44), lines: [v.tool('Update', main), v.result(words(patch, patch))] };
      yield { wait: ms(8, 14), lines: [v.tool('Bash', cmd)] };
    }
    const passed = `Tests  ${total} passed (${total})`;
    const built = `built in ${(2 + env.rand() * 6).toFixed(1)}s`;
    yield { wait: ms(14, 28), event: 'tests-passed', action: 'test', activity: doing('测试通过', 'Tests pass'), lines: [v.result(words(passed, passed), 'green')] };
    yield { wait: ms(6, 12), lines: [v.tool('Bash', 'npm run typecheck && npm run build'), v.result(words(built, built), 'green')] };
  }

  // Handed back: the handoff file is there, and it cheers for a moment before it settles.
  yield {
    wait: ms(12, 24),
    event: 'handoff',
    status: 'done',
    stage: 'returned',
    action: null,
    activity: doing('已交回', 'Handed back'),
    lines: [BLANK, v.tool('Write', `handoffs/${task.slug}.md`), v.say(words('已交回：改动说明和验证结果都写在交回文件里', 'Handed back: what changed and how it was checked are in the handoff file')), BLANK],
  };
  yield { wait: 4500, event: 'settle' };
  // A plan or a write-up is done once it's handed back. A change is read by the floor's reviewer first.
  if (code && env.reviewed()) {
    for (;;) {
      // Until the report is in (the director plays nothing for a bare wait).
      while (!env.verdict()) yield { wait: 2000 };
      if (env.verdict() === 'pass') break;
      // Sent back: it puts right what the report lists, runs the tests and hands back for another round.
      const issues = env.issues();
      yield {
        wait: ms(6, 12),
        event: 'rework',
        status: 'working',
        stage: 'working',
        action: 'read',
        activity: doing('按审查意见退修', 'Fixing what the review found'),
        lines: [BLANK, v.prompt(words(`按退修任务书修改：审查提出 ${issues.length} 个问题`, `Fix what the review found: ${issues.length} problem${issues.length > 1 ? 's' : ''}`)), BLANK, ...read(`reviews/${task.slug}.md`, 18, 40)],
      };
      for (const [i, issue] of issues.entries()) {
        const file = i % 2 ? spec : main;
        const diff = `+${int(4, 30)} -${int(0, 12)}`;
        yield { wait: ms(28, 56), action: 'edit', activity: doing(`改 ${file}`, `Editing ${file}`), lines: [BLANK, v.say(words(`第 ${i + 1} 条：${issue.zh}`, `Point ${i + 1}: ${issue.en}`)), v.tool('Update', file), v.result(words(diff, diff))] };
      }
      const total = int(18, 64);
      const passed = `Tests  ${total} passed (${total})`;
      yield { wait: ms(6, 12), action: 'test', activity: doing('运行测试', 'Running the tests'), lines: [BLANK, v.tool('Bash', `npm test -- ${task.area}`)] };
      yield { wait: ms(14, 28), activity: doing('测试通过', 'Tests pass'), lines: [v.result(words(passed, passed), 'green')] };
      yield {
        wait: ms(8, 16),
        event: 'handoff',
        status: 'done',
        stage: 'returned',
        action: null,
        activity: doing('已重新交回', 'Handed back again'),
        lines: [BLANK, v.tool('Update', `handoffs/${task.slug}.md`), v.say(words('已重新交回：交回文件里逐条写明了怎么改的', 'Handed back again: the handoff file says how each point was fixed')), BLANK],
      };
      yield { wait: 4500, event: 'settle' };
    }
    yield { wait: ms(8, 20), event: 'merge', status: 'idle', stage: 'merged', activity: doing('已合并', 'Merged') };
  } else if (code) yield { wait: ms(40, 100), event: 'merge', status: 'idle', stage: 'merged', activity: doing('已合并', 'Merged') };
  yield { wait: ms(30, 80), status: 'idle' };
}

/** What a review is of, for the reviewer's beats. */
export interface ReviewSubject {
  task: TaskDef;
  pr: number;
  round: number;
  outcome: 'pass' | 'fail';
  issues: readonly Words[];
}

/** Every beat of `member` reviewing a change: the brief, the handoff, the diff, the tests, the brief's points one by one, and the report. */
export function* reviewBeats(env: Pick<ScriptEnv, 'rand'>, member: CastMember, floor: DemoFloor, subject: ReviewSubject): Generator<Beat, void, void> {
  const v = member.style === 'claude' ? CLAUDE : CODEX;
  const int = (a: number, b: number) => Math.floor(a + env.rand() * (b - a + 1));
  const ms = (a: number, b: number) => Math.round((a + env.rand() * (b - a)) * 1000 * floor.slow);
  const { task, pr, round, outcome, issues } = subject;
  const leaf = task.slug.split('-').slice(-1)[0];
  const main = `src/${task.area}/${leaf}.ts`;
  const branch = `${task.kind}/${task.slug}`;
  const again = round > 1;
  const read = (file: string, a: number, b: number): TermLine[] => {
    const n = int(a, b);
    return [v.tool('Read', file), v.result(words(`读取 ${n} 行`, `Read ${n} lines`))];
  };

  yield {
    wait: 0,
    event: 'dispatch',
    status: 'working',
    stage: 'working',
    action: 'read',
    activity: words('读审查任务书', 'Reading the review brief'),
    lines: [v.header(member, floor), BLANK, v.prompt(words(`按审查任务书审查 #${pr}：${task.title.zh}${again ? `（第 ${round} 轮）` : ''}`, `Review #${pr} per the brief: ${task.title.en}${again ? ` (round ${round})` : ''}`)), BLANK],
  };
  yield { wait: ms(4, 8), lines: read(`handoffs/${task.slug}.md`, 24, 60) };
  const [files, added, removed] = [int(2, 6), int(20, 180), int(3, 60)];
  yield {
    wait: ms(6, 12),
    activity: words('看改动', 'Reading the diff'),
    lines: [v.tool('Bash', `git diff main...${branch} --stat`), v.result(words(`${files} 个文件，+${added} -${removed}`, `${files} files changed, +${added} -${removed}`))],
  };
  yield { wait: ms(12, 24), activity: words(`读 ${main}`, `Reading ${main}`), lines: read(main, 60, 320) };
  const total = int(18, 64);
  const passed = `Tests  ${total} passed (${total})`;
  yield { wait: ms(8, 16), action: 'test', activity: words('运行测试', 'Running the tests'), lines: [BLANK, v.tool('Bash', `npm test -- ${task.area}`)] };
  yield { wait: ms(12, 24), lines: [v.result(words(passed, passed), 'green')] };
  yield {
    wait: ms(8, 16),
    action: 'read',
    activity: words('逐条对照任务书', "Checking each point of the brief"),
    lines: [BLANK, v.say(again ? words('先核对上一轮提出的问题，再看其余改动', "Checking last round's points first, then the rest of the change") : words('逐条对照任务书的验收标准', 'Checking the change against each point of the brief'))],
  };
  const fails = outcome === 'fail';
  yield {
    wait: ms(10, 20),
    event: 'verdict',
    status: 'done',
    stage: 'returned',
    action: null,
    activity: fails ? words('审查不通过', 'Review failed') : words('审查通过', 'Review passed'),
    lines: [
      BLANK,
      v.tool('Write', `reviews/${task.slug}-${round}.md`),
      fails ? v.result(words(`结论：不通过，${issues.length} 个问题挡住交付`, `Verdict: fail. ${issues.length} problem${issues.length > 1 ? 's' : ''} block${issues.length > 1 ? '' : 's'} delivery`), 'red') : v.result(words('结论：通过', 'Verdict: pass'), 'green'),
      ...issues.map((w, i) => v.say(words(`${i + 1}. ${w.zh}`, `${i + 1}. ${w.en}`))),
      BLANK,
    ],
  };
  yield { wait: 4500, event: 'settle' };
  yield { wait: ms(6, 14), status: 'idle' };
}

/** A terminal that has only just been opened: what a line of `text` looks like in it (the header of an idle employee). */
export function idleLines(member: CastMember, floor: DemoFloor): TermLine[] {
  const v = member.style === 'claude' ? CLAUDE : CODEX;
  return [v.header(member, floor), BLANK];
}

export type { Line };

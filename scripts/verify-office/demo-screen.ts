// A made-up Claude Code screen for recordings (instance.ts `look: 'claude'`): a short conversation about nothing real,
// and an empty input box at the bottom that shows what was typed into the pane, the cursor after it. At 17 rows (the
// most the main card shows at its 24 px font) it fills the screen with nothing scrolled off.
// Everything on it is invented: no task, path, name or key of anyone's.

const DIM = '\x1b[90m', GREEN = '\x1b[32m', BOLD = '\x1b[1m', OFF = '\x1b[0m';

/** Cells a line takes: a Chinese character or full-width mark takes two. */
const width = (s: string) => [...s].reduce((n, c) => n + (/[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]/.test(c) ? 2 : 1), 0);

const TALK = [
  `${DIM}> 首页的图片加载有点慢，帮我看看是什么原因${OFF}`,
  '',
  `${GREEN}●${OFF} ${BOLD}Read${OFF}(src/pages/Home.tsx)`,
  `  ${DIM}⎿  Read 86 lines${OFF}`,
  '',
  '● 我看了首页的加载过程，主要有两个原因：',
  '  1. 首屏的大图没有压缩，一张就有 2.4 MB',
  '  2. 图片是一张接一张请求的，前一张加载完才开始下一张',
  '',
  `${DIM}> 好，先把方案写下来，我们再拆成任务${OFF}`,
  '',
  '● 方案的要点都在上面了，可以直接写成规格。',
  '',
];

export function claudeScreen(size: { cols: number; rows: number }, typed = '') {
  const inner = size.cols - 2;
  const top = `${DIM}╭${'─'.repeat(inner - 2)}╮${OFF}`;
  const bottom = `${DIM}╰${'─'.repeat(inner - 2)}╯${OFF}`;
  const field = `> ${typed}`;
  const input = `${DIM}│${OFF} ${field}${' '.repeat(Math.max(0, inner - 4 - width(field)))} ${DIM}│${OFF}`;
  const foot = `  ${DIM}? for shortcuts${OFF}`;
  const lines = [...TALK];
  while (lines.length < size.rows - 4) lines.push('');
  lines.push(top, input, bottom, foot);
  // The cursor in the input box, after what was typed.
  const row = size.rows - 2, col = 3 + width(field);
  return `\x1b[H\x1b[2J${lines.map((l) => ` ${l}`).join('\r\n')}\x1b[${row};${col + 1}H`;
}

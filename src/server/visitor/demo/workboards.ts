// The visitor office's work boards (shared/workboards.ts), made from the demo's own tasks (director.ts):
// what is in progress is a demo employee's current task, and when it is over it goes live, so its card
// flies across the wall as the real office's does. The decisions are the demo's blocked tasks and two
// made-up questions. No file is read.
import { WORK_BOARD_LIMIT, demoWorkBoards, type WorkBoards, type WorkCard } from '../../../shared/workboards.js';
import type { Lang } from '../lang.js';
import { finished, nameIn, type Director, type TaskRun } from './director.js';

const runKey = (r: TaskRun) => `run-${r.token}`;

export function demoBoards(director: Director, floorId: string, lang: Lang, now: number): WorkBoards | undefined {
  const b = director.board(floorId);
  if (!b) return undefined;
  const made = demoWorkBoards(lang, now);
  const doing = b.current.map((r): WorkCard => ({ key: runKey(r), title: r.task.title[lang], at: r.startedAt, who: { name: nameIn(r.member.name, lang), color: r.member.color } }));
  const shipped = b.past
    .filter(finished)
    .map((r): WorkCard => ({ key: `live-${r.token}`, title: r.task.title[lang], at: r.mergedAt ?? r.handedAt ?? r.startedAt, from: runKey(r) }))
    .sort((x, y) => y.at - x.at);
  const blocked = b.current.filter((r) => r.stage === 'blocked').map((r): WorkCard => ({ key: `ask-${r.token}`, title: r.task.title[lang], at: r.startedAt }));
  return {
    decisions: [...blocked, ...made.decisions].slice(0, WORK_BOARD_LIMIT),
    doing: doing.sort((x, y) => y.at - x.at).slice(0, WORK_BOARD_LIMIT),
    // Until the demo's own tasks go live, the made-up ones hold the board.
    shipped: [...shipped, ...made.shipped].slice(0, WORK_BOARD_LIMIT),
    demo: true,
    readAt: now,
  };
}

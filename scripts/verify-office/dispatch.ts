// Verification only: register the simulated employees named by a supplied copy of the dispatch log.
// Task files and the book stay in this instance's temporary home. The supplied log is read-only here.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { readDispatches } from '../../src/server/herdr/dispatches.js';

export function verificationDispatches(home: string, events: string, names: readonly string[], targets?: readonly string[]) {
  const root = path.join(home, 'dispatch-tasks'), book = path.join(home, 'dispatch-book.json');
  let stamp = '';
  const targetOf = (name: string) => targets && /^a\d+$/.test(name) ? targets[Number(name.slice(1)) - 1] : name;
  const latest = () => new Map(readDispatches(events, 4 * 1024 * 1024).map(d => [d.target, d]));
  const sync = () => {
    const records = latest();
    const entries = Object.fromEntries(names.flatMap((name, i) => {
      const d = records.get(targetOf(name) ?? '');
      if (!d) return [];
      const dir = path.join(root, name);
      mkdirSync(dir, { recursive: true });
      const taskfile = path.join(dir, '任务书.md');
      writeFileSync(taskfile, `# 验证用的模拟任务 ${name}\n状态：进行中\n`);
      return [[name, { name, pane_id: `w1:p${i}`, session_id: `verify-session-${i}`, taskfile, label: d.task, run_id: d.runId, registered_at: new Date(d.ts).toISOString() }]];
    }));
    const value = JSON.stringify(entries);
    if (value !== stamp) { writeFileSync(book, value); stamp = value; }
  };
  sync();
  return { sync, details: { book, events, roots: [root], session: async (a: { name: string }) => { const d = latest().get(targetOf(a.name) ?? ''); return { model: d?.model, effort: d?.effort }; } } };
}

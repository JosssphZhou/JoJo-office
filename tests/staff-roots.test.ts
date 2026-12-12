import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { StaffDetailsSource } from '../src/server/herdr/deliverables.js';

const agent = { pane_id: 'w:p', workspace_id: 'w', name: 'e', agent: 'codex', agent_session: { value: 's1' } };

test('the task, the book and the dispatch log are off until the environment names them, and several roots are searched', async (t) => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'staff-roots-'));
  t.after(() => { rmSync(home, { recursive: true, force: true }); delete process.env.AGENT_OFFICE_TASK_ROOTS; delete process.env.AGENT_OFFICE_DISPATCH_BOOK; });
  const handoffs = path.join(home, 'handoffs'), managers = path.join(home, 'managers');
  const nested = path.join(managers, 'proj/任务/某任务'); mkdirSync(nested, { recursive: true });
  mkdirSync(path.join(handoffs, 'other'), { recursive: true });
  const taskfile = path.join(nested, '开发任务书-1.md');
  writeFileSync(taskfile, '# brief');
  writeFileSync(path.join(nested, '交回.md'), '状态：已交回\n');
  const book = path.join(home, 'book.json');
  writeFileSync(book, JSON.stringify({ e: { name: 'e', pane_id: 'w:p', session_id: 's1', taskfile } }));
  const none = async () => undefined;

  delete process.env.AGENT_OFFICE_TASK_ROOTS; delete process.env.AGENT_OFFICE_DISPATCH_BOOK;
  assert.equal((await new StaffDetailsSource({ events: '', session: none }).read([agent])).size, 0, 'nothing is read with no variables set');

  process.env.AGENT_OFFICE_DISPATCH_BOOK = book;
  assert.equal((await new StaffDetailsSource({ events: '', session: none }).read([agent])).get('w:p')?.task, undefined, 'a book with no roots shows no task');

  process.env.AGENT_OFFICE_TASK_ROOTS = `${handoffs}:${managers}`;
  const source = new StaffDetailsSource({ events: '', session: none });
  const staff = (await source.read([agent])).get('w:p');
  assert.equal(staff?.task?.name, '某任务', 'a task file deeper than one folder, in the second root');
  assert.equal(staff?.stage, 'returned');
  assert.deepEqual(await source.document('w:p', staff!.task!.token, 'handoff'), { text: '状态：已交回\n' });
  assert.deepEqual(await source.document('w:p', staff!.task!.token, 'task'), { text: '# brief' });

  process.env.AGENT_OFFICE_TASK_ROOTS = handoffs;
  assert.equal((await new StaffDetailsSource({ events: '', session: none }).read([agent])).get('w:p')?.task, undefined, 'a task file in no root is not shown');
});

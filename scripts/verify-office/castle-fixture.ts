// Disposable castle questions and receipts, all under the verifier's own temporary home.
import { mkdirSync, utimesSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export function castleFixture(home: string) {
  const roots = path.join(home, 'castle-tasks');
  const task = path.join(roots, '演示项目', '任务', '发布时间');
  mkdirSync(task, { recursive: true });
  writeFileSync(path.join(task, '交回.md'), '状态：待决策\n\n问题：选择发布时间\n谁在等：演示工程经理\n\n## 选项\n- A：今天发布\n- B：明天发布（推荐）\n');
  const oldest = new Date(Date.now() - 60_000);
  utimesSync(path.join(task, '交回.md'), oldest, oldest);
  process.env.AGENT_OFFICE_TASK_ROOTS = roots;
  process.env.AGENT_OFFICE_BOSS_ASKS = path.join(home, 'castle-asks.md');
  process.env.AGENT_OFFICE_DECISION_LOG = path.join(home, 'castle-decisions.jsonl');
  process.env.AGENT_OFFICE_CASTLE_MACHINES = '';
  writeFileSync(process.env.AGENT_OFFICE_BOSS_ASKS, '1. 选择发布渠道\n2. 确认公告已完成\n不再问\n');
  let answered = false;
  return {
    status: (name: string, fallback: string) => name === 'mgr-1' ? (answered ? 'working' : 'blocked') : fallback,
    replied: (pane: string) => { if (pane === 'w1:p0') answered = true; },
  };
}

/** Obtain a temporary signed session through the normal one-use login API. Never save it as evidence. */
export async function castleSession(home: string, base: string, office: { signInLink(): string }) {
  const key = office.signInLink().split('key=')[1];
  const response = await fetch(base + '/api/link', { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ key }) });
  if (!response.ok) throw Error('verification sign-in failed');
  writeFileSync(path.join(home, 'castle-session.private'), response.headers.get('set-cookie')!.split(';')[0], { mode: 0o600 });
}

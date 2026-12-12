// The work boards' sources for a verify office with workBoards on, all under its own temporary home: task folders
// for the demo floors (a project folder is named as its floor, demo-project and so on), one for a project with no
// floor (its cards go to 其他), the boss's list, and a deploy record in the first floor's repository.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const TASKS: [project: string, task: string, status: string][] = [
  ['demo-project', '登录页适配深色模式', '进行中'],
  ['demo-project', '导出报表按月筛选', '进行中'],
  ['demo-project', '首页改版用方案 A 还是 B', '待决策'],
  ['demo-project-2', '搜索结果按相关度排序', '进行中'],
  ['demo-project-2', '是否下周发布 1.2 版', '待决策'],
  ['旧项目', '整理旧文档', '进行中'],
];

/** Makes the folders and points the office's work boards at them; `repo` is the first floor's repository. */
export function workBoardsFixture(home: string, repo: string) {
  const root = path.join(home, 'workboard-tasks');
  for (const [project, task, status] of TASKS) {
    const dir = path.join(root, project, '任务', task);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, '任务书.md'), `# ${task}\n`);
    writeFileSync(path.join(dir, '交回.md'), `状态：${status}\n\n验证用的模拟任务\n`);
  }
  writeFileSync(path.join(root, '老板回来要问.md'), '1. 验证用的老板问题\n');
  const env = { ...process.env, GIT_AUTHOR_NAME: 'verify', GIT_AUTHOR_EMAIL: 'verify@example.invalid', GIT_COMMITTER_NAME: 'verify', GIT_COMMITTER_EMAIL: 'verify@example.invalid' };
  for (const subject of ['新增：上传大文件时显示进度', '修复：列表滚动时卡顿']) execFileSync('git', ['-C', repo, 'commit', '-q', '--allow-empty', '-m', subject], { env });
  const deployed = path.join(home, 'deployed');
  writeFileSync(deployed, execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD']).toString());
  Object.assign(process.env, { AGENT_OFFICE_TASK_ROOTS: root, AGENT_OFFICE_DEPLOYED: deployed, AGENT_OFFICE_DEPLOY_REPO: repo });
}

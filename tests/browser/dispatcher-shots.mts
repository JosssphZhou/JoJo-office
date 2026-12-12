// Screenshots of the dispatcher machine, from the real office built into dist/ (npm run build:client):
//   node --import tsx tests/browser/dispatcher-shots.mts <folder for the pictures>
// It starts the office on 127.0.0.1:4714 with a made-up herdr agent list; the dispatch book, the handoff
// folders and the events log are real files in a temp home, and the browser sees the machine react to them:
// not connected, spinning, stopped on three things, the ticker, coins for a hand-back, the jackpot for a merge.
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { loadConfig } from '../../src/server/config.js';
import { startServer } from '../../src/server/server.js';

const OUT = process.argv[2];
const PORT = 4714;
mkdirSync(OUT, { recursive: true });
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function boot(sources: boolean) {
  const home = mkdtempSync(path.join(os.tmpdir(), 'dispatcher-shots-'));
  const root = path.join(home, 'handoffs');
  const book = sources ? path.join(home, 'watch.json') : '';
  const events = sources ? path.join(home, 'events.jsonl') : '';
  const entries: Record<string, unknown> = {};
  const agents: Record<string, unknown>[] = [];
  const repos: Record<string, string> = {};
  for (const name of ['agent-office', 'example-app', 'example-player']) {
    const dir = path.join(home, name);
    mkdirSync(dir);
    execFileSync('git', ['init', '-q', dir]);
    repos[name] = dir;
  }
  if (sources) {
    writeFileSync(book, '{}');
    writeFileSync(events, '');
  }
  const cfg = loadConfig(['--home', home, '--password', 'fixture', '--port', String(PORT)]);
  cfg.source = 'herdr';
  mkdirSync(path.join(home, 'public'));
  const office = await startServer(cfg, {
    publicDir: path.join(import.meta.dirname, '../../dist/public'),
    herdr: {
      pollMs: 2000,
      namer: null,
      eventsFile: events,
      details: { book, events, roots: [root], session: async (a) => ({ model: (a.agent_session as { model?: string } | undefined)?.model }) },
      run: async (args) => (args[0] === 'agent' ? JSON.stringify({ result: { agents } }) : args[0] === 'workspace' ? JSON.stringify({ result: { workspaces: [{ workspace_id: 'w', label: 'Test' }] } }) : ''),
      act: async () => {
        throw new Error('read-only');
      },
    },
  });
  const add = (name: string, label: string, project: string, model: string, agent = 'claude') => {
    const dir = path.join(root, label);
    mkdirSync(dir, { recursive: true });
    const taskfile = path.join(dir, '任务书.md');
    writeFileSync(taskfile, `# ${label}\n状态：进行中\n`);
    agents.push({ name, pane_id: `w:${name}`, workspace_id: 'w', agent, agent_status: 'working', cwd: repos[project], agent_session: { value: `s-${name}`, model } });
    entries[name] = { name, pane_id: `w:${name}`, label, kind: '开发', taskfile, agent, session_id: `s-${name}`, cwd: repos[project], registered_at: new Date().toISOString() };
    writeFileSync(book, JSON.stringify(entries));
  };
  const handoff = (label: string, first: string) => writeFileSync(path.join(root, label, '交回.md'), `${first}\n正文\n`);
  return { office, home, add, handoff, events, close: async () => { await office.shutdown(); rmSync(home, { recursive: true, force: true }); } };
}

const browser = await chromium.launch({ headless: true, channel: 'chromium' });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.addInitScript(() => {
  localStorage.setItem('agent-office.profile', JSON.stringify({ name: '验收', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
  localStorage.setItem('agent-office.settings', JSON.stringify({ muted: true, notify: false, view: 'first' }));
});
const page = await context.newPage();
page.setDefaultTimeout(30000);
const url = `http://127.0.0.1:${PORT}/`;
const YAW = Number(process.env.YAW ?? -1.5708);
const open = async () => {
  await page.goto(url);
  await page.waitForFunction(() => (window as any).__office?.net.up && !document.querySelector('#loading'));
  await page.waitForTimeout(1500);
  // Stand in front of the cabinet (east wall, z 7.05) and look at it.
  await page.evaluate(({ yaw, x, z, pitch }) => {
    const p = (window as any).__office.player;
    p.setView('first');
    p.pos.set(x, 0, z);
    p.camYaw = yaw;
    p.lookPitch = pitch;
  }, { yaw: YAW, x: Number(process.env.X ?? 13.8), z: Number(process.env.Z ?? 7.05), pitch: Number(process.env.PITCH ?? 0.55) });
  await page.waitForTimeout(800);
};
const shot = (name: string) => page.screenshot({ path: path.join(OUT, name) });

// 1. nothing to read: 未连接.
{
  const s = await boot(false);
  await open();
  await s.office.herdr.refresh();
  await page.waitForTimeout(1500);
  await shot('1-not-connected.png');
  await page.screenshot({ path: path.join(OUT, '1-not-connected-detail.png'), clip: { x: 270, y: 90, width: 900, height: 620 } });
  await s.close();
}

if (process.env.ONLY !== '1') // 2. a book: spin, stop on three things, coins, jackpot.
{
  const s = await boot(true);
  await open();
  await s.office.herdr.refresh();
  await page.waitForTimeout(2500);
  const log = (m: string) => console.log(new Date().toISOString().slice(11, 19), m);
  s.add('b1', '派活机每次派活都转', 'agent-office', 'claude-sonnet-5-5');
  await s.office.herdr.refresh();
  log('registered b1');
  await page.waitForTimeout(700);
  await shot('2-spinning.png');
  await page.screenshot({ path: path.join(OUT, '2-spinning-detail.png'), clip: { x: 270, y: 90, width: 900, height: 620 } });
  await page.waitForTimeout(3600);
  await shot('3-stopped.png');
  await page.screenshot({ path: path.join(OUT, '3-stopped-detail.png'), clip: { x: 270, y: 90, width: 900, height: 620 } });
  // more tasks, for the ticker.
  s.add('b2', '员工卡片显示在用模型', 'agent-office', 'gpt-6-astra', 'codex-cli');
  await s.office.herdr.refresh();
  await page.waitForTimeout(6500);
  s.add('b3', '一个项目一张长桌', 'example-app', 'claude-opus-5-5');
  await s.office.herdr.refresh();
  await page.waitForTimeout(6500);
  s.add('b4', '看板机器人接真实数据', 'example-player', 'gpt-6.1-sol', 'codex-cli');
  await s.office.herdr.refresh();
  await page.waitForTimeout(6500);
  await shot('4-ticker.png');
  await page.screenshot({ path: path.join(OUT, '4-ticker-detail.png'), clip: { x: 270, y: 90, width: 900, height: 620 } });
  // Back and down a little, to see the coins land.
  await page.evaluate(() => { const p = (window as any).__office.player; p.pos.set(12.2, 0, 7.05); p.lookPitch = 0.1; });
  await page.waitForTimeout(500);
  // handed back: coins.
  s.handoff('派活机每次派活都转', '状态：已交回');
  await s.office.herdr.refresh();
  log('handed back');
  await page.waitForTimeout(450);
  await shot('5-coins.png');
  await page.screenshot({ path: path.join(OUT, '5-coins-detail.png'), clip: { x: 270, y: 90, width: 900, height: 620 } });
  await page.waitForTimeout(1200);
  await shot('5b-coins-landed.png');
  // merged: jackpot.
  await page.waitForTimeout(4000);
  s.handoff('派活机每次派活都转', '状态：已合并');
  await s.office.herdr.refresh();
  log('merged');
  await page.waitForTimeout(600);
  await shot('6-jackpot.png');
  await page.screenshot({ path: path.join(OUT, '6-jackpot-detail.png'), clip: { x: 270, y: 90, width: 900, height: 620 } });
  await page.waitForTimeout(900);
  await shot('6b-jackpot-later.png');
  await s.close();
}
await browser.close();
process.exit(0);

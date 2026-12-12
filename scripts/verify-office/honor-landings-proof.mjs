// One-shot acceptance: real deployment log, simulated herdr panes, real office and 2x Chromium page.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, appendFileSync, writeFileSync, rmSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openClient, enter, runStep, watchErrors } from './drive.mjs';
import { NO_FEATURES } from '../../src/shared/features.ts';
import { startServer } from '../../src/server/server.ts';
import { sourceConfig } from '../../src/server/herdr/mode.ts';

const root = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const original = process.argv[2];
const out = process.argv[3];
if (!original || !out) throw new Error('usage: node --import tsx scripts/verify-office/honor-landings-proof.mjs <real landed.jsonl> <evidence dir>');
mkdirSync(out, { recursive: true });
const home = mkdtempSync(path.join(os.tmpdir(), 'honor-landings-proof-'));
// The office has no access to the caller's keys, home or other office settings.
for (const k of Object.keys(process.env)) if (/^(?:AGENT_OFFICE_|LINEAR_|GH_|HERDR_)/.test(k)) delete process.env[k];
process.env.HOME = path.join(home, 'home');
mkdirSync(process.env.HOME, { recursive: true });
let office, browser;
const report = { source: original, copiedToTemporaryOffice: true, simulated: ['two herdr panes', 'gh returns []', 'two appended deployment lines'], screenshots: [], events: [], errors: [] };
const port = await new Promise((resolve) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
});
try {
  const log = path.join(home, 'landed.jsonl');
  copyFileSync(original, log);
  const repo = path.join(home, 'repos', 'agent-office');
  mkdirSync(repo, { recursive: true });
  execFileSync('git', ['init', '-q'], { cwd: repo });
  const gh = path.join(home, 'gh');
  writeFileSync(gh, '#!/bin/sh\nprintf "[]\\n"\n', { mode: 0o700 });
  Object.assign(process.env, {
    AGENT_OFFICE_LANDINGS: log, AGENT_OFFICE_LANDINGS_POLL_MS: '200',
    AGENT_OFFICE_GH: gh, AGENT_OFFICE_MERGE_REPOS: 'example/office', AGENT_OFFICE_MERGE_POLL_MS: '1000',
  });
  const cfg = sourceConfig(['--source', 'herdr', '--host', '127.0.0.1', '--port', String(port), '--home', path.join(home, 'state'), '--no-open']);
  const panes = ['fix-jail-release-on-reopen', 'feat-honor-landings-live'];
  office = await startServer(cfg, {
    publicDir: path.join(root, 'dist/public'), features: { ...NO_FEATURES, king: '国王' },
    herdr: {
      namer: null, pollMs: 300, projectsFile: path.join(home, 'none.toml'), eventsFile: path.join(home, 'none.jsonl'),
      details: { book: path.join(home, 'none.json'), roots: [home], session: async () => undefined },
      run: async (args) => {
        if (args[0] === 'agent') return JSON.stringify({ result: { agents: panes.map((name, i) => ({ pane_id: `w1:p${i}`, workspace_id: 'w1', name, agent: 'claude', agent_status: 'working', cwd: repo })) } });
        if (args[0] === 'workspace') return JSON.stringify({ result: { workspaces: [{ workspace_id: 'w1', label: 'agent-office' }] } });
        if (args[0] === 'tab') return JSON.stringify({ result: { tabs: [] } });
        return '';
      },
      act: async () => ({ ok: false, out: '' }),
    },
  });
  report.port = port;
  report.http = (await fetch(`http://127.0.0.1:${port}/`)).status;
  browser = await openClient({ client: 'chromium', base: `http://127.0.0.1:${port}`, mode: 'herdr', size: [1440, 900], language: 'zh-CN', log: console.log });
  const { page } = browser;
  watchErrors(page, report.errors);
  await enter(page, 'herdr', console.log);
  await page.waitForFunction(() => window.__office.store.honorWall?.weeks?.[0]?.top && window.__office.store.honorWall?.total >= 12, null, { timeout: 15000 });
  report.history = await page.evaluate(() => window.__office.store.honorWall);
  if (!report.history.weeks[0].top || report.history.total < 12) throw new Error('real log did not fill a trophy');
  const shot = async (name) => { const p = path.join(out, name + '.png'); await page.screenshot({ path: p }); report.screenshots.push(p); };
  await runStep(page, { at: '荣誉墙', view: 'first', press: [], click: [], wait: 0, shot: '01-真实历史奖杯' }, out, 1, console.log);
  report.screenshots.push(path.join(out, '01-真实历史奖杯.png'));
  await runStep(page, { at: '铜锣', floor: 'agent-office', view: 'first', press: [], click: [], wait: 0, shot: '02-楼层锣' }, out, 2, console.log);
  report.screenshots.push(path.join(out, '02-楼层锣.png'));
  await page.evaluate(() => {
    window.__honorProof = [];
    window.__office.net.onMessage(m => { if (m.t === 'merge.celebrate' || m.t === 'gong') window.__honorProof.push(m); });
  });
  const append = (branch, commit, title) => appendFileSync(log, JSON.stringify({ branch, commit, repo: 'example/office', at: new Date().toISOString(), ...(title ? { title } : {}) }) + '\n');
  append('feat/honor-landings-live', 'b'.repeat(40), '新增：验收上线标题');
  await page.waitForFunction(() => window.__honorProof.some(m => m.t === 'merge.celebrate' && m.title === '验收上线标题') && window.__honorProof.some(m => m.t === 'gong' && m.why === 'merged'), null, { timeout: 8000 });
  report.events.push(...await page.evaluate(() => window.__honorProof));
  report.banner = await page.locator('.mb-text').first().textContent();
  if (!report.banner.includes('验收上线标题') || report.banner.includes('#')) throw new Error(`wrong landing banner: ${report.banner}`);
  if (report.events.find(m => m.t === 'gong')?.pr !== undefined) throw new Error('direct landing gong has PR number');
  await page.waitForTimeout(2000);
  await shot('03-上线横幅和楼层锣');
  await page.waitForTimeout(1500);
  await shot('03a-标题进入画面');
  await page.waitForTimeout(1500);
  await shot('03b-标题经过锣');
  await page.waitForTimeout(5000);
  append('feat/legacy-fallback', 'c'.repeat(40));
  await page.waitForFunction(() => window.__honorProof.some(m => m.t === 'merge.celebrate' && m.title === 'feat/legacy-fallback'), null, { timeout: 8000 });
  report.legacyBanner = await page.locator('.mb-text').first().textContent();
  if (!report.legacyBanner.includes('feat/legacy-fallback') || report.legacyBanner.includes('#')) throw new Error(`wrong legacy banner: ${report.legacyBanner}`);
  await page.waitForTimeout(1800);
  await shot('04-旧格式分支回退');
  await page.waitForTimeout(2000);
  await shot('04a-旧格式完整横幅');
  await page.waitForTimeout(5500);
  report.events = await page.evaluate(() => window.__honorProof);
  await runStep(page, { at: '荣誉墙', floor: 'lobby', view: 'first', press: [], click: [], wait: 0, shot: '05-上线后奖杯和计数' }, out, 5, console.log);
  report.screenshots.push(path.join(out, '05-上线后奖杯和计数.png'));
  await page.waitForFunction((before) => window.__office.store.honorWall?.total >= before + 2, report.history.total, { timeout: 15000 });
  report.after = await page.evaluate(() => window.__office.store.honorWall);
  if (!report.after.weeks[0].top || report.after.total !== report.history.total + 2) throw new Error('wall not updated after both landings');
  report.pixelRatio = await page.evaluate(() => devicePixelRatio);
  report.result = report.pixelRatio === 2 && report.errors.length === 0 ? 'PASS' : 'FAIL';
} catch (e) {
  report.result = 'FAIL'; report.failure = String(e.stack ?? e);
  if (browser?.page) await browser.page.screenshot({ path: path.join(out, '失败.png') }).catch(() => {});
} finally {
  try { await browser?.close(); report.browserClosed = !!browser; } catch (e) { report.closeError = String(e); }
  try { office?.shutdown(); report.officeStopped = !!office; } catch (e) { report.stopError = String(e); }
  rmSync(home, { recursive: true, force: true });
  report.temporaryCopyRemoved = true;
  writeFileSync(path.join(out, '清单.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ result: report.result, screenshots: report.screenshots, history: report.history?.total, after: report.after?.total, banner: report.banner, legacyBanner: report.legacyBanner, failure: report.failure, errors: report.errors }));
}
if (report.result !== 'PASS') process.exitCode = 1;

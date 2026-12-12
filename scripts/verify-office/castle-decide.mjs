// Real E, buttons and terminal input in an isolated verify office; all question files are temporary.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DEBUG_NOTE, enter, openClient, runStep, watchErrors } from './drive.mjs';
import { doctorInstance, listener, startInstance, stopInstance } from './instances.mjs';
import { watchOwlTerminal } from './owl-terminal.mjs';

export async function checkCastleDecisions({ out, language = 'zh-CN' }) {
  mkdirSync(path.dirname(out), { recursive: true });
  mkdirSync(out);
  const report = { status: 'FAIL', startedAt: new Date().toISOString(), language, positioning: DEBUG_NOTE,
    data: '模拟 herdr 工程经理和临时任务、问题清单、决定记录；临时登录走正常一次性入口；没有真实窗格输入；匿名卡片和伪造决定通过真实 WebSocket 请求验证', checks: [], shots: [], errors: [], steps: [] };
  let entry, client, visitorEntry, visitorClient;
  const events = [];
  const log = line => console.log(line);
  const check = (name, ok) => { report.checks.push({ name, ok: !!ok }); assert.ok(ok, name); log(`通过：${name}`); };
  let page;
  const shot = async name => {
    const file = path.join(out, name + '.png');
    await page.evaluate(async () => {
      const animations = [...document.querySelectorAll('.ui-backdrop, .ui-window')].flatMap(el => el.getAnimations());
      await Promise.all(animations.map(a => a.finished.catch(() => {})));
    });
    await page.screenshot({ path: file, timeout: 10_000 });
    report.shots.push(file);
  };
  const step = async (at, options = {}) => report.steps.push(await runStep(page, { at, press: [], click: [], wait: 0.8, ...options }, out, report.steps.length + 1, log));
  const snapshot = async () => page.evaluate(() => {
    const o = window.__office;
    return { count: o.store.castle?.decisions.length, line: o.court()?.interactables.filter(it => !it.off).map(it => ({ deskId: it.deskId, x: it.x, z: it.z })),
      positions: [...o.workerViews].map(([id, v]) => { const p = v.model.root.getWorldPosition(v.model.root.position.clone()); return { id, x: p.x, z: p.z, spot: o.court()?.spotOf(id) }; }) };
  });
  const openFront = async (employee = false) => {
    await page.waitForFunction(employee => {
      const o = window.__office;
      return o.court().interactables.some(it => !it.off && [...o.store.workers.values()].some(w => w.deskId === it.deskId && (employee ? !w.id.startsWith('decision:') : w.id.startsWith('decision:'))));
    }, employee, { timeout: 30_000 });
    const target = await page.evaluate(employee => {
      const o = window.__office, it = o.court().interactables.find(it => !it.off && [...o.store.workers.values()].some(w => w.deskId === it.deskId && (employee ? !w.id.startsWith('decision:') : w.id.startsWith('decision:'))));
      const w = [...o.store.workers.values()].find(w => w.deskId === it?.deskId);
      const root = w && o.workerViews.get(w.id)?.model.root;
      const pos = root?.getWorldPosition(root.position.clone());
      return it && w && pos ? { x: it.x, z: it.z, y: Math.max(0, pos.y + 0.07), id: w.id } : null;
    }, employee);
    assert.ok(target, 'someone is in line');
    await step(`${target.x + 1.1},${target.z},${target.y}`, { face: '西', view: 'first', pitch: -0.55 });
    await page.keyboard.press('Shift');
    await page.waitForFunction(() => !!document.pointerLockElement);
    await page.keyboard.press('KeyE');
    return target;
  };
  try {
    entry = await startInstance({ castle: true, workers: 0, features: { owl: true, king: '国王' } });
    check('一次性办公室的进程、端口和首页自检通过', (await doctorInstance(entry.port)).ok);
    const source = path.join(entry.home, 'castle-tasks', '演示项目', '任务', '发布时间', '交回.md');
    const asks = path.join(entry.home, 'castle-asks.md'), receipt = path.join(entry.home, 'castle-decisions.jsonl');
    const original = [readFileSync(source), readFileSync(asks)];
    client = await openClient({ client: 'chromium', base: entry.base, mode: 'herdr', language, size: [1440, 900], log });
    page = client.page;
    watchErrors(page, report.errors); watchOwlTerminal(page, events);
    const cookie = readFileSync(path.join(entry.home, 'castle-session.private'), 'utf8');
    const split = cookie.indexOf('=');
    await page.context().addCookies([{ name: cookie.slice(0, split), value: cookie.slice(split + 1), url: entry.base }]);
    await page.reload(); await enter(page, 'herdr', log);
    report.webgl = await page.evaluate(() => { const gl = window.__office.renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info'); return { renderer: gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER), viewport: [innerWidth, innerHeight], dpr: devicePixelRatio }; });
    check('实际截图像素比为 2', report.webgl.dpr === 2);
    await step('3.3,-21.8', { floor: '地下城堡', face: '北', view: 'first', pitch: 0.2, shot: '国王之手-改后' });
    check('地下城堡的国王之手不显示主对话小标签', await page.evaluate(() => window.__office.world().herald.person.doingText === ''));
    await page.waitForFunction(() => {
      const o = window.__office, it = o.court().interactables.find(it => !it.off), w = [...o.store.workers.values()].find(w => w.deskId === it?.deskId), v = o.workerViews.get(w?.id);
      if (!it || !v) return false;
      const p = v.model.root.getWorldPosition(v.model.root.position.clone());
      return Math.hypot(p.x - it.x, p.z - it.z) < 0.3;
    }, null, { timeout: 30_000 });
    const employee = await openFront(true);
    await page.locator('.live-terminal .live-view[data-ready="true"]').waitFor({ timeout: 10_000 });
    await shot('举手员工-E打开终端');
    check('举手员工按 E 打开终端而非决定卡片', !await page.locator('.castle-decision').count());
    await page.locator('.live-terminal .xterm-screen').click();
    await page.keyboard.insertText('同意，请继续执行'); await page.keyboard.press('Enter');
    await page.waitForFunction(id => window.__office.store.workers.get(id)?.status === 'working', employee.id);
    await page.locator('.live-terminal .close').click();
    check('员工回复后恢复工作且没有决定记录', !existsSync(receipt));
    await shot('举手员工-回复后离队');
    await page.waitForTimeout(4000);
    report.before = await snapshot();
    const target = await openFront();
    await page.locator('.castle-decision').waitFor();
    await shot('按E打开决定卡片');
    const options = page.locator('.castle-decision-controls > button');
    check('决定按钮使用当前页面语言', (await options.last().innerText()) === (language === 'zh-CN' ? '已决定' : 'Already decided'));
    check('推荐选项位于第一位', (await options.first().innerText()).includes('明天发布'));
    check('卡片显示等待者', (await page.locator('.castle-decision-waiting').innerText()).includes('演示工程经理'));
    await page.locator('.castle-decision .close').click();
    await page.waitForFunction(() => window.__office.player.enabled && !!document.pointerLockElement);
    check('点击关闭直接回到鼠标视角', true);
    await page.keyboard.press('KeyE'); await page.locator('.castle-decision').waitFor();
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__office.player.enabled && !!document.pointerLockElement);
    check('Esc关闭直接回到鼠标视角', true);
    await page.keyboard.press('KeyE'); await page.locator('.castle-decision').waitFor();
    await page.evaluate(id => { window.__castleLeaving = window.__office.workerViews.get(id).model.root; }, target.id);
    const before = await page.evaluate(() => { const root = window.__castleLeaving; const p = root.getWorldPosition(root.position.clone()); return { x: p.x, z: p.z }; });
    await options.first().click();
    await page.waitForFunction(() => !document.querySelector('.castle-decision') && window.__office.store.castle.decisions.length === 2);
    report.motion = [];
    for (const [i, ms] of [0, 700, 1400, 2100].entries()) {
      if (ms) await page.waitForTimeout(700);
      report.motion.push(await page.evaluate(() => { const root = window.__castleLeaving; const p = root.getWorldPosition(root.position.clone()); return { x: p.x, z: p.z, heading: root.rotation.y, visible: !!root.parent }; }));
      await shot(`确认后走开-${i}`);
    }
    check('收到成功确认后队伍数字由3变2', (await snapshot()).count === 2);
    check('决定小人真实走开', report.motion.some(p => Math.hypot(p.x - before.x, p.z - before.z) > 1));
    report.after = await snapshot();
    const nextId = report.after.positions.find(p => p.id.startsWith('decision:'))?.id;
    const prior = report.before.positions.find(p => p.id === nextId), later = report.after.positions.find(p => p.id === nextId);
    check('后面的待决策小人向前移动', prior && later && later.z < prior.z - 0.3);
    const record = JSON.parse(readFileSync(receipt, 'utf8').trim());
    check('决定选项写入服务器记录', record.decision === 'B：明天发布');
    writeFileSync(path.join(out, '决定样例.jsonl'), JSON.stringify({ ...record, source: '<临时任务目录>/演示项目/任务/发布时间/交回.md' }) + '\n');
    const free = await openFront(); await page.locator('.castle-decision').waitFor();
    await page.locator('.castle-decision input').fill('<script>明天发布</script>');
    await page.locator('.castle-decision-input button').click();
    await page.waitForFunction(() => window.__office.store.castle.decisions.length === 1);
    check('自填决定按纯文本落盘', JSON.parse(readFileSync(receipt, 'utf8').trim().split('\n')[1]).decision === '<script>明天发布</script>');
    await page.waitForTimeout(1200); await openFront(); await page.locator('.castle-decision').waitFor();
    await page.locator('.castle-decision-controls > button').click();
    await page.waitForFunction(() => window.__office.store.castle.decisions.length === 0);
    check('不填内容点击已决定也能确认', JSON.parse(readFileSync(receipt, 'utf8').trim().split('\n')[2]).decision === '');
    check('两份来源逐字节保持不变', original[0].equals(readFileSync(source)) && original[1].equals(readFileSync(asks)));
    report.terminalEvents = events;
    // A new unsigned page remains an observer. No browser-supplied identity can give it the decide entry.
    await page.context().clearCookies(); await page.reload(); await enter(page, 'herdr', log);
    // Completed sources deliberately remain unchanged; add an isolated new pending question for this check.
    writeFileSync(asks, readFileSync(asks, 'utf8').replace('不再问', '3. 匿名旁观者不可决定\n不再问'));
    await step('0,-23.6', { floor: '地下城堡', face: '北', view: 'first' });
    await page.waitForFunction(() => window.__office.store.castle?.decisions.length === 1, null, { timeout: 10_000 });
    report.newItem = await snapshot();
    check('新增待决策已经进入王座排队流程', report.newItem.positions.some(p => p.id.startsWith('decision:') && p.spot >= 0));
    // Send a real read request independently of the new figure's travel time; no DOM response is mocked.
    const observerId = await page.evaluate(() => 'decision:' + window.__office.store.castle.decisions[0].id);
    await page.evaluate(id => window.__office.net.send({ t: 'castle.decision.open', id }), observerId);
    await page.locator('.castle-decision').waitFor();
    await shot('匿名旁观者-无决定入口');
    check('匿名旁观卡片没有决定按钮', !await page.locator('.castle-decision-controls').count());
    const unchanged = readFileSync(receipt);
    await page.evaluate(id => window.__office.net.send({ t: 'castle.decision.resolve', id, text: '伪造旁观者决定', admin: true }), observerId);
    await page.waitForTimeout(200);
    check('伪造旁观者决定未改记录', unchanged.equals(readFileSync(receipt)));
    // The existing visitor boundary denies castle entry itself. Capture E on the actual disposable visitor page.
    visitorEntry = await startInstance({ mode: 'visitor', workers: 0 });
    visitorClient = await openClient({ client: 'chromium', base: visitorEntry.base, mode: 'visitor', language, size: [1440, 900], log });
    page = visitorClient.page; await enter(page, 'visitor', log);
    await page.keyboard.press('KeyE');
    await shot('访客-按E无决定入口');
    check('访客页面没有决定入口或地下城堡楼层', await page.evaluate(() => !document.querySelector('.castle-decision-controls') && window.__office.store.floor !== 'herdr-castle'));
    page = client.page;
    // Fresh lobby page avoids mixing floor navigation with hint assertions.
    await page.goto(entry.base); await enter(page, 'herdr', log);
    await step('大厅', { view: 'third', press: ['KeyZ'], wait: 4, shot: '海德薇-改后' });
    const hint = await page.locator('#hint').innerText();
    report.owlHint = hint;
    check('海德薇提示只显示名字与终端按键', /^(?:海德薇|Hedwig|雪鸮|Snowowl|Owl)E(?:终端|Terminal)$/.test(hint.replace(/\s/g, '')));
    check('页面没有错误', report.errors.length === 0);
    report.status = 'PASS';
  } catch (error) {
    report.error = String(error.stack ?? error);
    if (page) {
      report.failureState = await snapshot().catch(() => null);
      report.failureDOM = await page.locator('body').innerText().catch(() => '');
      await shot('失败').catch(e => { report.screenshotError = String(e); });
    }
    throw error;
  } finally {
    report.terminalEvents = events;
    if (entry?.home && existsSync(path.join(entry.home, 'terminal-actions.jsonl'))) writeFileSync(path.join(out, '模拟终端输入.jsonl'), readFileSync(path.join(entry.home, 'terminal-actions.jsonl')));
    if (entry?.log && existsSync(entry.log)) writeFileSync(path.join(out, '服务端.log'), readFileSync(entry.log));
    await visitorClient?.close(); await client?.close();
    if (visitorEntry) report.visitorCleanup = await stopInstance(visitorEntry.port);
    if (entry) { report.cleanup = await stopInstance(entry.port); report.cleanup.portFree = !listener(entry.port); }
    report.finishedAt = new Date().toISOString();
    writeFileSync(path.join(out, '清单.json'), JSON.stringify(report, null, 2));
  }
  return report;
}

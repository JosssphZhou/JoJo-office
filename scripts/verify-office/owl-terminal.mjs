// End-to-end owl terminals: real elevator buttons, Z, E and keyboard input, with simulated herdr only.
import assert from 'node:assert/strict';
import path from 'node:path';
import { runStep } from './drive.mjs';

export function watchOwlTerminal(page, events) {
  page.on('websocket', ws => {
    const record = (direction, payload) => {
      let m;
      try { m = JSON.parse(String(payload)); } catch { return; }
      const recordedAt = new Date().toISOString();
      if (['floor.go', 'owl.call', 'live.open', 'live.close', 'live.closed', 'live.input'].includes(m.t)) events.push({ recordedAt, direction, ...m });
      if (m.t === 'floor.enter') events.push({ recordedAt, direction, t: m.t, floor: m.floor, owlId: m.owl?.workerId });
      if (m.t === 'live.frame') events.push({ recordedAt, direction, t: m.t, workerId: m.workerId, cols: m.cols, rows: m.rows, data: m.data });
    };
    ws.on('framesent', e => record('sent', e.payload));
    ws.on('framereceived', e => record('received', e.payload));
  });
}

export async function checkOwlTerminals(page, out, events, log, steps = []) {
  const main = await page.evaluate(() => window.__office.store.owl?.workerId);
  assert.ok(main, 'the herdr main conversation was discovered');
  const project = await page.evaluate(() => window.__office.store.floors.find(f => f.name === 'demo-project'));
  assert.ok(project, 'one simulated project floor');
  const type = async marker => {
    const start = events.length;
    await page.locator('.staff-card .live-view[data-ready="true"] .xterm-screen').click();
    await page.keyboard.insertText(marker);
    await page.keyboard.press('Enter');
    const deadline = Date.now() + 5000;
    while (!events.slice(start).some(e => e.t === 'live.frame' && e.workerId === main && e.data.includes(`${marker} [Enter]`)) && Date.now() < deadline) await page.waitForTimeout(50);
    assert.ok(events.slice(start).some(e => e.t === 'live.input' && e.workerId === main && e.data === marker), 'browser keyboard sent the marker');
    assert.ok(events.slice(start).some(e => e.t === 'live.frame' && e.workerId === main && e.data.includes(`${marker} [Enter]`)), 'simulated pane received input and Enter, and streamed the receipt back');
    assert.equal(await page.locator('.staff-term-status.failed').count(), 0);
    await page.waitForTimeout(500);
    log(`实时输入与回显：${marker}`);
  };
  for (const [i, floor] of ['大厅', project.name, '地下城堡', '天台酒吧'].entries()) {
    // Close by its own button: Esc belongs to the pane once the screen has keyboard focus.
    if (await page.locator('.staff-card').count()) await page.locator('.staff-card .close').click();
    const step = await runStep(page, { at: '0,2', floor, press: ['KeyZ'], click: [], wait: 0, shot: `${i + 1}-${floor}-呼唤` }, out, i + 1, log);
    await page.waitForFunction(() => window.__owl?.call.phase === 'beside', null, { timeout: 10_000 });
    await page.keyboard.press('KeyE');
    await page.locator('.staff-card').waitFor({ timeout: 5000 });
    await page.waitForFunction(() => document.querySelector('.staff-card .live-view')?.dataset.ready === 'true' || !!document.querySelector('.staff-term-status.failed'), null, { timeout: 5000 });
    assert.equal(await page.locator('.staff-term-status.failed').count(), 0, `${floor}: main conversation disconnected`);
    await type(`验证-${floor}`);
    const file = path.join(out, `${i + 1}-${floor}-实时输入.png`);
    await page.screenshot({ path: file });
    step.shots.push(file);
    step.did.push('按 E 打开主对话，点击终端，真实键盘输入与 Enter，收到模拟窗格的实时回显');
    steps.push(step);
  }
  // Keep the exact same card/stream: its elevator button opens the real elevator over it.
  await page.evaluate(() => { window.__verifyOwlCard = document.querySelector('.staff-card'); });
  const start = events.length;
  await page.locator('.staff-card footer button', { hasText: '电梯' }).click();
  await page.locator('.elevator').waitFor({ timeout: 5000 });
  // Visibility alone includes the first transparent frame of the window's opening animation.
  await page.locator('.elevator').evaluate(async el => {
    await Promise.all([el, el.parentElement].flatMap(node => node.getAnimations().map(animation => animation.finished)));
  });
  await page.screenshot({ path: path.join(out, '5-主对话上打开电梯.png') });
  await page.locator('.elevator .floor-btn').filter({ has: page.locator('.floor-name', { hasText: /^大厅$/ }) }).click();
  await page.waitForFunction(() => window.__office.store.floor === 'herdr-all' && !document.querySelector('#fade.on') && !document.querySelector('.elevator'), null, { timeout: 10_000 });
  assert.ok(await page.evaluate(() => window.__verifyOwlCard === document.querySelector('.staff-card')), 'the original card survives the ride');
  assert.ok(!events.slice(start).some(e => e.t === 'live.open' || e.t === 'live.close' || (e.t === 'live.closed' && e.workerId === main)), 'the original terminal stream stays open');
  await type('验证-天台回大厅仍连接');
  const file = path.join(out, '5-天台回大厅仍连接.png');
  await page.screenshot({ path: file });
  steps.push({ floor: '大厅', shots: [path.join(out, '5-主对话上打开电梯.png'), file], did: ['天台主对话内点电梯，点大厅，原窗口未关闭或重开，真实输入与回显成功'] });
  return steps;
}

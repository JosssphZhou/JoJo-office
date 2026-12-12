// Real office/browser acceptance: mapped targets preserve real rows; a no-follow-up failure may be constructed.
import assert from 'node:assert/strict';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { runStep } from './drive.mjs';

export async function checkDispatchJudgements(page, entry, out, log, steps) {
  if (!entry.dispatchEvents || entry.mode !== 'herdr') throw new Error('dispatch-judgement needs --dispatch-events naming a disposable copy');
  const evidence = { checks: [], constructed: [] };
  readFileSync(entry.dispatchEvents, 'utf8').split('\n').forEach((line, i) => {
    if (!line.trim()) return;
    const row = JSON.parse(line);
    if (row.id === 'verify-no-follow-up') evidence.constructed.push({ line: i + 1, ...row });
  });
  const save = () => writeFileSync(path.join(out, '派活判断验证.json'), JSON.stringify(evidence, null, 2));
  const pass = name => { evidence.checks.push(name); log(`通过：${name}`); save(); };
  const shot = async name => {
    await page.waitForFunction(() => document.getAnimations().filter(a => a.effect?.getComputedTiming().iterations !== Infinity && a.effect?.target?.closest?.('.modal, .backdrop')).every(a => a.playState === 'finished'));
    const frame = await page.evaluate(() => window.__office.renderer.info.render.frame);
    await page.waitForFunction(f => window.__office.renderer.info.render.frame >= f + 2, frame);
    const cover = await page.evaluate(() => {
      const el = document.querySelector('.modal.dispatch-judgement');
      if (!el) return null;
      const r = el.querySelector('header').getBoundingClientRect();
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return { topmost: el.contains(top), opacity: getComputedStyle(el).opacity, width: r.width };
    });
    if (cover) { assert.equal(cover.topmost, true); assert.equal(cover.opacity, '1'); }
    const file = path.join(out, `${name}.png`); await page.screenshot({ path: file });
    evidence.checks.push({ screenshot: name, cover }); save(); return file;
  };
  const originalTargets = entry.dispatchTargets;
  const absentName = originalTargets ? 'a05' : 'a04';
  const cases = originalTargets ? [
    ['a01', '真实普通卡片', 'Codex Sol，把握 0.98'],
    ['a02', '真实改派卡片', '建议 Codex Sol，经理改为 Codex Astra'],
    ['a03', '真实拿不准056卡片', '拿不准 0.56，经理定了 Codex Astra'],
    ['a04', '真实拿不准057卡片', '拿不准 0.57，经理定了 Codex Sol'],
    ['a05', '真实无判断卡片', 'GPT-6.1 Sol'],
  ] : [
    ['a01', '普通卡片改后', 'Codex Sol，把握 0.98'],
    ['a02', '改派卡片改后', '建议 Codex Sol，经理改为 Claude Opus 5.5'],
    ['a03', '拿不准卡片改后', '拿不准 0.57，经理定了 Claude Opus 5.5'],
    ['a04', '无判断卡片改后', 'GPT-6.1 Sol'],
  ];
  for (const [name, label, expected] of cases) {
    steps.push(await runStep(page, { at: '长桌', card: name, press: [], click: [], wait: 1.5, shot: label }, out, steps.length + 1, log));
    const row = page.locator('.staff-card .dispatch-judgement-row');
    assert.ok((await row.innerText()).includes(expected), `${name} assignment row: ${await row.innerText()}`);
    if (name === absentName) {
      assert.doesNotMatch(await row.innerText(), /把握|第二选择|派活判断/);
      assert.equal(await row.locator('button').isVisible(), false);
      pass('只有派发行时只显示型号，没有空把握或判断按钮');
      continue;
    }
    assert.match(await row.innerText(), /第二选择/);
    await page.evaluate(() => { window.__dispatchCard = document.querySelector('.staff-card'); });
    await row.getByRole('button', { name: '派活判断', exact: true }).click();
    const dialog = page.locator('.modal.dispatch-judgement');
    await dialog.waitFor();
    assert.equal(await dialog.locator('tbody tr').count(), 5);
    assert.equal(await dialog.locator('.judgement-recent li').count(), 10);
    assert.doesNotMatch(await dialog.innerText(), /JEV/);
    assert.match(await dialog.innerText(), /概率|把握/);
    await shot(`${name}-判断全文`);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    assert.equal(await page.evaluate(() => document.querySelector('.staff-card') === window.__dispatchCard && window.__office.player.enabled === false), true);
    pass(`${name}：Esc 回到同一张卡片，卡片仍接管鼠标`);
    await row.getByRole('button', { name: '派活判断', exact: true }).click();
    await dialog.getByRole('button', { name: '关闭', exact: true }).click();
    await dialog.waitFor({ state: 'detached' });
    assert.equal(await page.evaluate(() => document.querySelector('.staff-card') === window.__dispatchCard), true);
    await shot(`${name}-关闭判断回原卡片`);
    pass(`${name}：右上角 ✕ 回到同一张卡片`);
  }
  const response = await page.evaluate(() => [...window.__office.store.workers.values()].filter(w => /^a0[1-5]$/.test(w.name)).map(w => ({ id: w.id, name: w.name, staff: w.staff })));
  writeFileSync(path.join(out, '服务端派发响应.json'), JSON.stringify(response, null, 2));
  assert.equal(response.find(w => w.name === 'a03').staff.dispatchJudgement.confidence, originalTargets ? 0.56 : 0.57);
  if (originalTargets) {
    const recent = response.find(w => w.name === 'a03').staff.recentDispatchJudgements;
    for (const [id, confidence, model] of [
      ['7c141c1615dc453993c08b4bdc7bb673', 0.48, 'gpt-6-astra'],
      ['994f2f5e9751438cb0830041e203bd5b', 0.56, 'gpt-6-astra'],
      ['31d7824925db4fbeb470e59d1595c083', 0.57, 'gpt-6.1-sol'],
    ]) {
      const d = recent.find(d => d.id === id);
      assert.equal(d?.confidence, confidence); assert.equal(d?.actual?.model, model);
    }
    const pending = recent.find(d => d.id === 'verify-no-follow-up');
    assert.ok(pending); assert.equal(pending.uncertain, true); assert.equal(pending.actual, undefined);
    pass('完全没有后续派发的构造判断没有经理结果；有派发而无判断的卡片仍只显示型号');
    pass('真实样本的三条拿不准摘要都有经理实际派发结果，0.48 和 0.56 共用第一条后续派发');
  }
  pass('真实办公室送到页面的员工数据含拿不准判断和跨 run_id 关联');
  if (originalTargets) return evidence;
  const added = [
    { type: 'decision', id: 'verify-live-decision', run_id: 'verify-live-run', ts: '2026-10-05T07:01:00.000Z', point: 'dispatch', question: '模拟追加派活', task_title: '追加验证任务', options: { 'codex-cli:gpt-6.1-sol:high': '逻辑修复', 'claude:claude-opus-5-5:high': '界面开发' }, jev_choice: 'codex-cli:gpt-6.1-sol:high', confidence: 0.91, disposition: 'apply', probabilities: { 'codex-cli:gpt-6.1-sol:high': 0.75, 'claude:claude-opus-5-5:high': 0.25 } },
    { type: 'dispatch', id: 'verify-live-dispatch', run_id: 'verify-live-run', caused_by: 'verify-live-decision', ts: '2026-10-05T07:01:01.000Z', target: originalTargets?.[4] ?? 'a04', task: '追加验证任务', actual: { executor: 'codex-cli', model: 'gpt-6.1-sol', effort: 'high' } },
  ];
  const line = readFileSync(entry.dispatchEvents, 'utf8').trimEnd().split('\n').length + 1;
  evidence.constructed = added.map((r, i) => ({ line: line + i, ...r }));
  save();
  appendFileSync(entry.dispatchEvents, added.map(r => JSON.stringify(r)).join('\n') + '\n');
  await page.waitForFunction(() => document.querySelector('.staff-card .dispatch-judgement-row')?.textContent.includes('把握 0.91'));
  await shot('追加新派发后卡片自动更新');
  pass('副本追加构造判断和派发行后，已打开卡片自动更新，无需重开');
  await page.locator('.staff-card .dispatch-judgement-row').getByRole('button', { name: '派活判断', exact: true }).click();
  assert.match(await page.locator('.modal.dispatch-judgement tbody').innerText(), /75.0%|25.0%/);
  await shot('追加判断概率全文');
  await page.keyboard.press('Escape');
  await page.locator('.modal.dispatch-judgement').waitFor({ state: 'detached' });
  pass('追加的同 run_id 判断也可查看概率');
  return evidence;
}

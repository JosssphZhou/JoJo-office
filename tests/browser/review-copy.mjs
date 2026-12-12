// Real app entry points on a disposable office. Roster/terminal data is supplied by fake-herdr-office;
// bookshelf contents are actual Markdown read from the test roster's repository, never mocked requests.
import { signInFixture } from './review-auth.mjs';
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
const [base, out, phase = 'after'] = process.argv.slice(2);
if (!base || !out || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname) || new URL(base).port === '4610') throw Error('Disposable local office required');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, channel: 'chromium', args: [...(process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : []), '--force-device-scale-factor=2', '--window-size=1440,987'] });
const context = await browser.newContext({ viewport: null, locale: 'zh-CN' });
await signInFixture(context, base);
await context.addInitScript(() => {
  localStorage.setItem('agent-office.language', 'zh-CN');
  localStorage.setItem('agent-office.settings', JSON.stringify({ muted: true, notify: false, view: 'third' }));
});
const page = await context.newPage(); page.setDefaultTimeout(15000);
const errors = [], checks = [];
page.on('pageerror', e => errors.push(e.message));
const shot = async name => { await page.waitForTimeout(500); await page.screenshot({ path: `${out}/${name}.png`, animations: 'disabled' }); };
const menu = async label => { await page.keyboard.press('Tab'); await page.locator('.menu-item').filter({ hasText: label }).first().click(); };
const close = async () => { await page.locator('#modal-root .close').first().click(); };
try {
  await page.goto(base);
  await page.getByRole('textbox', { name: '你的名字', exact: true }).fill('界面验收');
  await shot('01-用户起点');
  await page.getByRole('button', { name: /进入办公室/ }).click();
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'));
  await menu('电梯');
  await page.locator('.floor-btn').filter({ hasText: '3D 办公室' }).click();
  await page.waitForFunction(() => window.__office.store.currentFloor()?.name === '3D 办公室' && window.__office.workerViews.size >= 6 && window.__office.arrivals.walkers.length === 0);
  await shot('02-进入项目楼层');
  checks.push('选择角色 → 电梯 → 3D 办公室，六名模拟员工');
  await menu('操作说明');
  await shot('03-操作说明');
  const help = await page.locator('.help-text').allTextContents();
  if (phase === 'after') assert.ok(help.every(t => !t.includes('。')));
  await close();
  // Position near the real bookshelf, then use the actual E interaction.
  await page.evaluate(() => { const o = window.__office, p = o.player, b = o.office.interactables.find(i => i.kind === 'bookshelf'); p.stand(); p.setView('first'); p.pos.set(b.x, 0, b.z - 1); p.camYaw = Math.PI; p.lookPitch = 0; p.updateCamera(true); });
  await page.waitForTimeout(700); await page.keyboard.press('KeyE');
  await page.locator('.bookshelf').waitFor();
  await page.locator('.bs-meta').filter({ hasText: /read|分钟/ }).waitFor();
  await shot('04-书架文档');
  const count = await page.locator('.bs-count').innerText(), meta = await page.locator('.bs-meta').innerText();
  if (phase === 'after') { assert.ok(!/docs?|min read/.test(count + meta)); assert.match(count, /篇文档/); assert.match(meta, /分钟/); }
  await page.locator('.bookshelf input').fill('绝不匹配的文档999999');
  await page.locator('.bs-none').waitFor(); await shot('05-搜索无结果');
  if (phase === 'after') assert.match(await page.locator('.bs-count').innerText(), /0 \/ \d+ 篇文档/);
  await close(); checks.push('走到书架按 E → 读取真实仓库文档 → 筛选无结果（失败路径）');
  await page.goto(`${base}/?overview`);
  await page.waitForFunction(() => window.__office?.workerViews.size >= 6 && window.__office.arrivals.walkers.length === 0 && !document.querySelector('#loading'));
  await shot('06-六员工俯视');
  const labels = await page.evaluate(() => { const o=window.__office, result=[]; o.scene.traverse(s=>{if(s.name==='worker-name'&&s.visible)result.push({text:s.userData.text,link:s.userData.labelLink});}); return result; });
  await page.goto(base); await page.waitForFunction(() => window.__office?.workerViews.size >= 6 && !document.querySelector('#loading'));
  await page.evaluate(() => { const o=window.__office,p=o.player,v=[...o.workerViews.values()][1],at=v.model.root.getWorldPosition(p.pos.clone());p.stand();p.setView('first');p.pos.set(at.x,0,at.z+2);p.camYaw=0;p.lookPitch=-0.1;p.updateCamera(true); });
  await shot('07-六员工第一人称');
  checks.push(phase === 'after' ? '六员工长桌俯视和第一人称，用户入口截图' : '六员工长桌俯视和第一人称，改前对照');
  await menu('设置'); await page.getByRole('tab',{name:'办公楼',exact:true}).click();
  await page.getByRole('radio',{name:'太空站',exact:true}).click();
  await page.waitForFunction(()=>window.__office.store.map.pick==='station'); await close();
  await shot('08-太空站中文');
  await menu('文档'); await page.locator('.bookshelf').waitFor(); await shot('09-太空站书架'); await close();
  checks.push('设置 → 办公楼 → 太空站 → 文档');
  await writeFile(`${out}/result.json`,JSON.stringify({phase,checks,count,meta,labels,errors},null,2));
  assert.deepEqual(errors,[]); console.log(JSON.stringify({phase,checks,count,meta,errors},null,2));
} catch(error) {
  await shot('failure').catch(()=>{});
  await writeFile(`${out}/failure.json`,JSON.stringify({error:String(error),errors,text:await page.locator('body').innerText().catch(()=>'' )},null,2));
  throw error;
} finally {
  await page.evaluate(() => window.__office?.net.send({t:'map.set',map:'office'})).catch(()=>{});
  await browser.close();
}

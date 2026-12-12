// Read-only browser acceptance against the task's isolated server, never the live office.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
const [base, out] = process.argv.slice(2);
if (!base || new URL(base).hostname !== '127.0.0.1' || new URL(base).port !== '4699' || !out) throw new Error('Use 127.0.0.1:4699 and an evidence directory');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, channel: 'chromium' });
const errors = [], steps = [];
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1280 } });
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(`${base}/?overview`);
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'));
  const floors = await page.evaluate(() => window.__office.store.floors.map(f => ({ id:f.id, name:f.name, people:f.workers, wing:f.wing })));
  assert.equal(floors[0].name, '大厅');
  assert.ok(floors.every(f => !f.id.startsWith('herdr-ws-')));
  await page.locator('#project').click();
  await page.locator('.floor-item.add').click();
  await page.locator('.elevator').waitFor();
  await page.screenshot({ animations:'disabled', path: `${out}/电梯面板.png` });
  steps.push('打开办公室，点左上角楼层目录，再打开电梯');
  const projects = floors.filter(f => f.id.startsWith('herdr-project-')).slice(0, 2);
  assert.equal(projects.length, 2);
  for (let i = 0; i < projects.length; i++) {
    const floor = projects[i];
    if (i) { await page.locator('#project').click(); await page.locator('.floor-item.add').click(); }
    await page.locator('.elevator .floor-btn').filter({ has: page.locator('.floor-name', { hasText: floor.name }) }).click();
    await page.waitForFunction(id => {
      const o = window.__office;
      return o.store.floor === id && o.workerViews.size === o.store.workers.size && o.arrivals.walkers.length === 0 && Math.abs(o.camera.fov - 34) < .1;
    }, floor.id);
    // Let the periodic name-label placement complete before capturing the rendered frame.
    await page.waitForTimeout(800);
    const state = await page.evaluate(() => {
      const o = window.__office;
      return { floor:o.store.floor, people:o.store.workers.size, rendered:o.workerViews.size, desks:[...o.store.workers.values()].map(w => w.deskId) };
    });
    const colors = await page.evaluate(() => {
      const o = window.__office;
      o.renderer.render(o.scene,o.camera);
      const c = document.createElement('canvas'); c.width=48; c.height=48;
      const g = c.getContext('2d'); g.drawImage(o.renderer.domElement,0,0,48,48);
      const data = g.getImageData(0,0,48,48).data, colors = new Set();
      for(let i=0;i<data.length;i+=4) colors.add(`${data[i]>>4},${data[i+1]>>4},${data[i+2]>>4}`);
      return colors.size;
    });
    assert.ok(colors > 70, `rendered office must be visible, not an upper-storey wall (${colors} colors)`);
    assert.equal(new Set(state.desks).size, state.people);
    assert.ok(state.desks.every(Boolean));
    await page.screenshot({ animations:'disabled', path: `${out}/项目全景-${floor.name}.png` });
    steps.push({ action:`电梯进入 ${floor.name}`, ...state });
  }
  const target = await page.evaluate(() => {
    const o = window.__office, [id,v] = [...o.workerViews][0];
    o.camera.updateMatrixWorld(); o.scene.updateMatrixWorld(true);
    const p = v.model.root.getWorldPosition(v.model.root.position.clone()); p.y += .7; p.project(o.camera);
    return { id,x:(p.x+1)*innerWidth/2,y:(1-p.y)*innerHeight/2 };
  });
  await page.mouse.click(target.x,target.y);
  await page.locator('.staff-card').waitFor();
  // The card is his name, his status and his terminal: no workspace or tab line (the terminal says it all).
  const card = await page.locator('.staff-card h2').innerText();
  assert.ok(card.trim()); assert.equal(await page.locator('.staff-where').count(), 0);
  await page.screenshot({ animations:'disabled', path:`${out}/员工卡片.png` });
  steps.push({action:'点击员工，卡片只有名字、状态和终端',card});
  await page.locator('.staff-card button[aria-label="关闭"]').click();
  await page.locator('.staff-card').waitFor({state:'detached'});
  // Failure is harmless navigation to a nonexistent floor, with no pane command sent.
  const before = await page.evaluate(() => window.__office.store.floor);
  await page.evaluate(() => window.__office.net.send({t:'floor.go',floor:'missing-project-floor'}));
  await page.waitForFunction(() => [...document.querySelectorAll('.toast')].some(e => /No such floor|没有这个楼层|楼层不存在/.test(e.textContent)));
  assert.equal(await page.evaluate(() => window.__office.store.floor),before);
  await page.screenshot({ animations:'disabled',path:`${out}/不存在楼层-保持原层.png`});
  steps.push('请求不存在的楼层，显示失败提示并停留原层');
  assert.deepEqual(errors,[]);
  await writeFile(`${out}/浏览器验收.json`,JSON.stringify({ source:process.env.FLOOR_DATA_KIND || 'real herdr',capturedAt:new Date().toISOString(),floors,steps,errors },null,2));
  console.log(JSON.stringify({result:'passed',floors:floors.length,people:floors.reduce((n,f)=>n+f.people,0),steps:steps.length}));
} finally { await browser.close(); }

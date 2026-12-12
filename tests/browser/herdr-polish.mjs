// Run against an isolated observer server. Uses real herdr data; never sends a pane command.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
const [base, out, check = 'overview'] = process.argv.slice(2);
if (!base || !out || new URL(base).port !== '4693' || new URL(base).hostname !== '127.0.0.1') throw new Error('Use the isolated observer on 127.0.0.1:4693');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, channel: 'chromium' });
const results = [];
try {
  const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } });
  await context.addInitScript(() => {
    localStorage.setItem('agent-office.profile', JSON.stringify({ name: '打磨验证', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
    localStorage.setItem('agent-office.settings', JSON.stringify({ muted: true, notify: false, view: 'first' }));
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  await page.goto(`${base}/${check === 'overview' ? '?overview' : ''}`);
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading') && window.__office.store.workers.size > 0);
  if (check === 'overview') {
    for (const viewport of [{ width: 1440, height: 900 }, { width: 720, height: 1280 }]) {
      await page.setViewportSize(viewport);
      await page.waitForFunction(() => window.__office.arrivals.walkers.length === 0 && Math.abs(window.__office.camera.fov - 34) < .1);
      // Labels settle on the periodic overview scale update.
      await page.waitForTimeout(1000);
      const labels = await page.evaluate(() => {
        const o = window.__office, camera = o.camera;
        camera.updateMatrixWorld(); o.scene.updateMatrixWorld(true);
        return [...o.workerViews.entries()].flatMap(([id, v]) => {
          const s = v.model.nameTag;
          if (!s) return [];
          const position = s.getWorldPosition(s.position.clone());
          const ndc = position.clone().project(camera);
          if (Math.abs(ndc.x) > 1 || Math.abs(ndc.y) > 1 || Math.abs(ndc.z) > 1) return [];
          const size = s.getWorldScale(s.scale.clone());
          const depth = -position.applyMatrix4(camera.matrixWorldInverse).z;
          const w = size.x * camera.projectionMatrix.elements[0] / depth * innerWidth / 2;
          const h = size.y * camera.projectionMatrix.elements[5] / depth * innerHeight / 2;
          const x = (ndc.x + 1) * innerWidth / 2, y = (1 - ndc.y) * innerHeight / 2;
          return [{ id, name: o.store.workers.get(id)?.topic, left: x - s.center.x * w, right: x + (1 - s.center.x) * w, top: y - (1 - s.center.y) * h, bottom: y + s.center.y * h }];
        });
      });
      await page.screenshot({ path: `${out}/overview-${viewport.width}.png` });
      results.push({ viewport, labels });
    }
    await writeFile(`${out}/overview.json`, JSON.stringify(results, null, 2));
    for (const { viewport, labels } of results) {
      assert.ok(labels.length > 0);
      for (const l of labels) assert.ok(l.left >= 6 && l.right <= viewport.width - 6 && l.top >= 6 && l.bottom <= viewport.height - 6, `${viewport.width}: ${l.id} clipped: ${JSON.stringify(l)}`);
    }
  }
  if (check === 'desks') {
    await page.keyboard.press('Escape');
    await page.locator('#project').click();
    await page.screenshot({ path: `${out}/floor-picker.png` });
    const emptyFloor = await page.evaluate(() => window.__office.store.floors.find(f => f.addedBy === 'herdr' && f.workers === 0));
    assert.ok(emptyFloor, 'a real empty workspace is needed');
    await page.locator('.floor-item').filter({ has: page.locator('.floor-name', { hasText: emptyFloor.name }) }).first().click();
    await page.waitForFunction(id => window.__office.store.floor === id, emptyFloor.id);
    const desk = await page.evaluate(() => {
      const o = window.__office;
      const d = [...o.office.desks.values()].find(d => !d.def.room && !d.def.station && !d.def.beanbag).def;
      o.player.pos.set(d.x + Math.sin(d.rotY) * 2.4, 0, d.z + Math.cos(d.rotY) * 2.4);
      o.player.camYaw = d.rotY; o.player.lookPitch = -.2;
      return d.id;
    });
    await page.waitForFunction(() => document.querySelector('#hint')?.textContent.includes('空'));
    await page.screenshot({ path: `${out}/empty-desk-before-e.png` });
    const hint = await page.locator('#hint').innerText();
    await page.keyboard.press('e');
    await page.keyboard.press('p');
    await page.keyboard.press('b');
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${out}/empty-desk-after-e.png` });
    const modals = await page.locator('.modal').allTextContents();
    await writeFile(`${out}/desks.json`, JSON.stringify({ emptyFloor: emptyFloor.name, desk, hint, modals }, null, 2));
    assert.doesNotMatch(hint, /安排成员|雇|终端|Shell|Hire/);
    assert.equal(modals.length, 0, 'E at an empty observer desk must not open hiring');
  }
  if (check === 'floors') {
    const data = await page.evaluate(() => {
      const o = window.__office;
      return { employees: o.store.workers.size, floors: o.store.floors.map(f => ({ name: f.name, id: f.id, workers: f.workers })) };
    });
    assert.equal(data.floors.find(f => f.id === 'herdr-all').workers, data.employees);
    assert.equal(data.floors.filter(f => f.id !== 'herdr-all').reduce((sum, f) => sum + f.workers, 0), data.employees);
    await page.locator('#project').click();
    await page.locator('.floor-item.add').click();
    await page.locator('.elevator').waitFor();
    const all = page.locator('.elevator .floor-btn').filter({ has: page.locator('.floor-name', { hasText: '全部 agent' }) });
    await all.scrollIntoViewIfNeeded();
    assert.match(await all.innerText(), new RegExp(`💻 ${data.employees}\\b`));
    await page.screenshot({ path: `${out}/elevator-counts.png` });
    await page.keyboard.press('Escape');
    // Failure path: bypass the hidden hiring UI. The page refuses the request with the notice (the server refuses it too: tests/herdr-observer.test.ts).
    await page.evaluate(() => window.__office.net.send({ t: 'worker.spawn', deskId: 'desk-1' }));
    await page.getByText('这里只能看，不能启动或删除员工，也不能直接输入命令。想回话，请点员工卡片。', { exact: true }).waitFor();
    await page.screenshot({ path: `${out}/spawn-refused.png` });
    await writeFile(`${out}/floors.json`, JSON.stringify({ ...data, failure: 'direct worker.spawn refused by observer server' }, null, 2));
  }
  console.log(JSON.stringify({ check, result: 'passed', views: results.map(r => ({ viewport: r.viewport, labels: r.labels.length })) }));
} finally { await browser.close(); }

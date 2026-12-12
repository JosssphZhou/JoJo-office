// Ordinary Chromium against an isolated native office. Desk messages are intercepted: no real panes or agents.
// The office runs with the machine room and the projector on (AGENT_OFFICE_ROOM_HOST=<a host that doesn't answer>,
// AGENT_OFFICE_BRIEFING_DIR=<an empty folder>), and OFFICE_BROWSER is a full Chromium: the headless shell never captures the mouse.
//   OFFICE_TEST_PASSWORD=... OFFICE_BROWSER=... node tests/browser/merged-features.mjs http://127.0.0.1:4760 /tmp/merged-evidence
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
const [base, out] = process.argv.slice(2);
if (!base || !out || !process.env.OFFICE_TEST_PASSWORD || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Provide a disposable local office and OFFICE_TEST_PASSWORD');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, ...(process.env.OFFICE_BROWSER ? { executablePath: process.env.OFFICE_BROWSER } : {}) });
const errors = [], checks = [], sent = [];
let page;
try {
  const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
  await context.request.post(`${base}/api/login`, { data: { password: process.env.OFFICE_TEST_PASSWORD } });
  await context.addInitScript(() => {
    localStorage.setItem('agent-office.profile', JSON.stringify({ name: 'Browser fixture', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
    localStorage.setItem('agent-office.settings', JSON.stringify({ muted: true, needsYouSound: 'off', notify: false, view: 'first' }));
    // A saved 'first' only holds once the third-person default has been taken over (state/persist.ts).
    localStorage.setItem('agent-office.view-default', 'third');
    window.__painted = [];
    window.__locks = [];
    const request = Element.prototype.requestPointerLock;
    Element.prototype.requestPointerLock = function(...args) {
      const r = request.apply(this,args);
      r?.then(() => window.__locks.push('acquired'), e => window.__locks.push(String(e)));
      return r;
    };
    const fill = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function(text, ...args) { window.__painted.push(String(text)); return fill.call(this, text, ...args); };
  });
  page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/linear/board?*', route => route.fulfill({ json: {
    kind: 'today', title: '今天三件事', url: 'https://linear.app', readAt: 0,
    note: '示例数据：这台电脑上没有找到 Linear 密钥',
    columns: ['todo','doing','done'].map((key,i) => ({key, label:['待办','进行中','完成'][i], total:1,
      cards:[{identifier:`示例-${i+1}`,title:'示例：排查录音漏字',url:'https://linear.app'}]})),
  } }));
  await page.routeWebSocket('**/ws?*', socket => {
    const server = socket.connectToServer();
    server.onMessage(data => socket.send(data));
    socket.onMessage(data => {
      const msg = JSON.parse(String(data));
      if (!msg.t.startsWith('desk.')) return server.send(data);
      sent.push(msg);
      if (msg.t === 'desk.card') socket.send(JSON.stringify({ t: 'desk.card', workerId: msg.workerId, workspace: 'Fixture workspace', origName: 'fixture-worker', lines: ['用户输出保持原文 {0} $&', 'May I continue?'] }));
      if (msg.t === 'desk.reply') socket.send(JSON.stringify({ t: 'desk.result', workerId: msg.workerId, what: 'reply', ok: true }));
    });
  });
  const ready = async () => {
    await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'));
    const close = page.locator('.elevator .close'); if (await close.isVisible()) await close.click();
    await page.keyboard.press('Escape');
    await page.evaluate(() => {
      const o = window.__office;
      o.store.floor = 'fixture-floor';
      o.store.floors = [{ id: 'fixture-floor', name: 'Fixture floor', addedBy: 'herdr' }];
      o.store.emit('floors');
      const desks = [...o.office.desks.values()].filter(d => !d.def.station).slice(0,27);
      for (const [i,d] of desks.entries()) o.store.workers.set(`fixture-${i}`, { id: `fixture-${i}`, kind: 'agent', provider: 'claude', deskId: d.def.id, name: `Worker ${i+1}`, topic: i === 0 ? '测试任务 {0} $&' : `Fixture task ${i+1}`, color: '#4f86f7', status: i === 0 ? 'needs_input' : 'working', acked: false, createdBy: 'herdr', createdAt: Date.now(), cols: 80, rows: 24, viewers: [], viewerIds: [], action: 'edit' });
      o.store.emit('workers');
      o.player.pos.set(8, 0, 7); o.player.camYaw = 0; o.player.lookPitch = -0.08;
      o.dog.sync({ name: '不理', path: [[4, 4]], speed: 0, elapsed: 0, act: 'sit', breed: 'corgi_long', coat: 7 }, performance.now());
      o.cat.sync({ name: '卡皮', path: [[3, 4]], speed: 0, elapsed: 0, act: 'sit', fromY: 0, toY: 0 }, performance.now());
    });
    await page.waitForFunction(() => window.__office.workerViews.size === 27);
    await page.waitForFunction(() => window.__painted.includes('To do') || window.__painted.includes('待办'));
  };
  await page.goto(`${base}/?tb=0`);
  for (const lang of ['zh-CN','en']) {
    await ready();
    const english = lang === 'en';
    assert.equal(await page.locator('html').getAttribute('lang'), lang);
    // Real keyboard movement with the normal renderer and all 27 workers present.
    const start = await page.evaluate(() => window.__office.player.pos.toArray());
    await page.keyboard.down('KeyW');
    await page.waitForFunction(start => window.__office.player.pos.distanceTo({x:start[0], y:start[1], z:start[2]}) > .4, start);
    await page.keyboard.up('KeyW');
    await page.screenshot({ animations: 'disabled', path: `${out}/${lang}-first-person.png` });
    await page.evaluate(() => window.__office.player.unlock());
    await page.waitForFunction(() => !document.pointerLockElement);
    // The waiting worker's card opens from a click on the worker (the top-left count is gone: the banner says it).
    const openWaitingCard = async () => {
      // Face the waiting worker from three metres away and click them, again if they were still walking to their desk.
      for (let i = 0; i < 6; i++) {
        await page.evaluate(() => {
          const o = window.__office, pl = o.player;
          const w = [...o.store.workers.values()].find((x) => x.status === 'needs_input');
          const at = o.workerViews.get(w.id).model.root.getWorldPosition(pl.pos.clone());
          pl.stand(); pl.pos.set(at.x, 0, at.z + 3); pl.camYaw = 0; pl.lookPitch = -0.25; pl.camPitch = 0.25; pl.camDist = 5; pl.updateCamera(true);
        });
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        const p = await page.evaluate(() => {
          const o = window.__office;
          const w = [...o.store.workers.values()].find((x) => x.status === 'needs_input');
          const at = o.workerViews.get(w.id).model.root.getWorldPosition(o.player.pos.clone());
          o.camera.updateMatrixWorld(); at.y += 0.7; at.project(o.camera);
          return { x: (at.x + 1) * innerWidth / 2, y: (1 - at.y) * innerHeight / 2 };
        });
        await page.mouse.click(p.x, p.y);
        if (await page.locator('.staff-card').waitFor({ timeout: 1500 }).then(() => true, () => false)) return;
        await page.evaluate(() => window.__office.player.unlock());
        await page.waitForFunction(() => !document.pointerLockElement);
      }
    };
    await openWaitingCard();
    assert.equal(await page.locator('.staff-chip').innerText(), english ? 'NEEDS YOU' : '等你回复');
    assert.equal(await page.locator('.staff-card h2').innerText(), '测试任务 {0} $&');
    // The card is the terminal: no question box and no reply box (a reply is typed into the terminal).
    assert.equal(await page.locator('.staff-card input, .staff-lines').count(), 0);
    await page.screenshot({ animations: 'disabled', path: `${out}/${lang}-staff-card.png` });
    // Check one close route per language so Chromium's repeated pointer-lock request quota
    // does not turn an unrealistically fast open/close loop into a false application failure.
    if (english) await page.locator('.staff-card .close').click();
    else await page.keyboard.press('Escape');
    await page.waitForFunction(() => !!document.pointerLockElement && !document.querySelector('.staff-card'));
    await page.evaluate(() => window.__office.player.unlock());
    await page.waitForFunction(() => !document.pointerLockElement);
    const copy = await page.evaluate(() => ({ painted: [...new Set(window.__painted)], pets: [window.__office.dog.name, window.__office.cat.name], quality: window.__office.renderer.getPixelRatio() }));
    assert.deepEqual(copy.pets, english ? ['Buli','Kapi'] : ['不理','卡皮']);
    for (const text of english ? ['Windows room','Transcription','To do','Sample: Investigate missing words in recordings'] : ['Windows 机房','转写','待办','示例：排查录音漏字']) assert.ok(copy.painted.join('').replace(/\s/g,'').includes(text.replace(/\s/g,'')), `missing canvas copy ${text}`);
    checks.push({ lang, workers: 27, movement: true, replyPreserved: true, close: english ? 'X' : 'Escape', pointerLockedAfterClose: true, locks: await page.evaluate(() => window.__locks), pets: copy.pets, canvasCopy: true });
    await page.keyboard.press('KeyH');
    assert.ok((await page.locator('#modal-root').innerText()).includes(english ? 'The office cat sleeps' : '办公室的猫'));
    await page.keyboard.press('Escape');
    if (!english) {
      await page.keyboard.press('Tab');
      await page.locator('.menu-item').filter({hasText:'设置'}).click();
      await Promise.all([page.waitForNavigation(), page.getByRole('combobox',{name:'语言',exact:true}).selectOption('en')]);
    }
  }
  assert.deepEqual(errors, []);
  await writeFile(`${out}/result.json`, JSON.stringify({ checks, errors, deskMessageCount: sent.length }, null, 2));
  console.log(JSON.stringify({ checks, errors }, null, 2));
} catch (e) {
  await page?.screenshot({path:`${out}/failure.png`}).catch(()=>{});
  await writeFile(`${out}/failure.json`, JSON.stringify({error:String(e),errors,player:await page?.evaluate(() => { const p=window.__office?.player; return p && {canLock:p.canLock,locked:p.locked,lockPending:p.lockPending,letting:p.letting,letGo:p.letGo,everLocked:p.everLocked,lockFailed:p.lockFailed,enabled:p.enabled,fine:matchMedia('(pointer: fine)').matches,active:navigator.userActivation.isActive}; }).catch(()=>null),body:await page?.locator('body').innerText().catch(()=> '')},null,2));
  throw e;
} finally { await browser.close(); }

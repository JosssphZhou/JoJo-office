/** Full user path on a real isolated office, with simulated gateway, gbot and herdr data only.
 * Run with testq -- node --import tsx tests/browser/robot-corner.mts <evidence directory>.
 * It creates its own ports and services; it cannot be pointed at a real office or robot.
 */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { robotFixture, freeRobotPort } from '../support/robot-office.js';
import { startVisitorServer, VISITOR_DEFAULTS } from '../../src/server/visitor/server.js';
import { ROBOT } from '../../src/shared/robot.js';

const output = process.argv[2];
if (!output) throw new Error('Give an evidence directory');
await mkdir(output, {recursive:true});
const publicDir = path.resolve('dist/public');
// No real integration credentials are needed by this simulated office.
delete process.env.LINEAR_API_KEY;
const on = await robotFixture({publicDir});
const off = await robotFixture({publicDir,off:true});
const port = await freeRobotPort();
const visitor = await startVisitorServer({...VISITOR_DEFAULTS,host:'127.0.0.1',port,publicDir});
const browser = await chromium.launch({headless:true,channel:'chromium'});
const errors: string[] = [];
const checks: string[] = [];
const context = await browser.newContext({viewport:{width:1280,height:800},locale:'zh-CN',deviceScaleFactor:1});
await context.addInitScript(() => {
  localStorage.setItem('agent-office.language','zh-CN');
  localStorage.setItem('agent-office.profile',JSON.stringify({name:'机器人测试',color:'#4f86f7',look:{skin:2,hair:1,style:0}}));
  localStorage.setItem('agent-office.settings',JSON.stringify({view:'third',muted:true,quality:'low',notify:false}));
  localStorage.setItem('agent-office.floor','herdr-all');
});
const page = await context.newPage();
page.on('pageerror', e => errors.push(e.message));
const shot = async (name: string) => {
  await page.waitForSelector('#loading', {state:'hidden'});
  // Capture settled scene and modal transitions, rather than their fade-in frame.
  await page.waitForTimeout(650);
  await page.screenshot({path:path.join(output,name+'.png')}); checks.push(name);
};
/** `d` out in front of the robot's desk, and the camera's yaw looking back at the robot from there. */
const front = (d: number) => ({x: ROBOT.x + Math.sin(ROBOT.rotY) * d, z: ROBOT.z + Math.cos(ROBOT.rotY) * d, yaw: ROBOT.rotY});
const near = front(2.3);
const place = async () => {
  await page.evaluate((p) => {
    const o = (window as any).__office;
    o.player.pos.set(p.x,0,p.z);
    o.player.camYaw = p.yaw; o.player.camPitch = .22; o.player.camDist = 3.2; o.player.facing = p.yaw - Math.PI;
  }, front(2.7));
  await page.waitForFunction(() => !(document.querySelector('.robot-overlay') as HTMLElement)?.hidden);
};
try {
  await page.goto(on.base+'/?tb=1');
  await page.waitForFunction(() => (window as any).__office?.office.robot?.group.visible);
  await page.evaluate(() => (window as any).__robot.ready);
  await page.waitForSelector('#loading', {state:'hidden'});
  await place();
  await page.waitForFunction(() => document.querySelector('.robot-status')?.textContent?.includes('设备 在线'));
  await page.evaluate((yaw) => {(window as any).__office.player.camYaw=yaw+.3;}, ROBOT.rotY);
  await page.waitForFunction((yaw) => Math.abs((window as any).__office.camera.rotation.y - yaw) > .15, ROBOT.rotY);
  await shot('lobby-online');
  await page.evaluate((yaw) => {(window as any).__office.player.camYaw=yaw;}, ROBOT.rotY);
  // Walk the last step and use the ordinary E registry, rather than directly opening a window.
  await page.keyboard.down('KeyW');
  await page.waitForFunction(([x, z]) => { const p=(window as any).__office.player.pos; return Math.hypot(p.x - x, p.z - z) < 2.3; }, [ROBOT.x, ROBOT.z]);
  await page.keyboard.up('KeyW');
  await page.waitForFunction(() => !document.querySelector('#hint')?.classList.contains('hidden') && document.querySelector('#hint')?.textContent?.includes('说话'));
  await shot('hint-near');
  await page.keyboard.press('KeyE');
  await page.waitForSelector('.robot-letter textarea');
  await page.locator('.robot-letter textarea').fill('你好，请给我一份测试专用回复。');
  await shot('letter-input');
  await page.locator('.robot-letter textarea').press('Enter');
  await page.waitForSelector('.robot-bubble:not([hidden])');
  await page.waitForFunction(() => !document.querySelector('.robot-letter'));
  assert.equal(on.calls.filter(c => c.path==='say').length,0);
  await shot('reply-bubble');
  await page.locator('.robot-preview').click();
  await page.waitForSelector('.robot-full');
  assert.equal(await page.locator('.robot-full-text').textContent(),on.text);
  assert.equal(await page.evaluate(() => (window as any).robotInjected),undefined);
  assert.equal(on.calls.filter(c => c.path==='say').length,0);
  await shot('reply-full');
  await page.locator('.robot-full button.slot-letter-send').click();
  await page.waitForFunction(() => document.body.textContent?.includes('机器人在说话'));
  assert.equal(on.calls.filter(c => c.path==='say').length,1);
  await shot('say-confirmed');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.robot-full') && (window as any).__office.player.enabled);
  // Explicitly test the first-person close contract with genuine canvas/key events.
  await page.evaluate((yaw) => {
    const p=(window as any).__office.player;p.view='first';p.camYaw=yaw;p.lookPitch=-.12;
    (window as any).__robotKeys=[];
    window.addEventListener('keydown',e => {
      if (!['KeyE','Escape'].includes(e.code)) return;
      (window as any).__robotKeys.push({code:e.code,key:e.key,repeat:e.repeat,target:(e.target as HTMLElement)?.tagName,enabled:p.enabled,modal:!!document.querySelector('.robot-letter')});
    },true);
  }, ROBOT.rotY);
  await page.locator('canvas').first().click();
  await page.keyboard.press('KeyE');
  await page.waitForSelector('.robot-letter');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !!document.pointerLockElement && (window as any).__office.player.enabled);
  checks.push('Esc restores first-person mouse-look');
  // Let the aim tick catch up after the modal returned the mouse, then aim at the physical screen.
  await page.evaluate((yaw) => {const p=(window as any).__office.player;p.camYaw=yaw;p.lookPitch=-.12;}, ROBOT.rotY);
  await page.waitForFunction(() => document.activeElement?.id === 'scene' && !document.querySelector('#hint')?.classList.contains('hidden') && document.querySelector('#hint')?.textContent?.includes('说话'));
  await page.keyboard.press('KeyE');
  await page.waitForSelector('.robot-letter');
  await page.locator('.robot-letter button.close').click();
  await page.waitForFunction(() => !!document.pointerLockElement && (window as any).__office.player.enabled);
  checks.push('close button restores first-person mouse-look');
  // Return to third person for pointer-accessible bubble evidence.
  await page.evaluate(() => {(window as any).__office.player.yieldMouse();(window as any).__office.player.view='third';});
  await place();
  on.connected(false);
  // POST always refreshes the status first; then refresh the actual polling UI.
  await page.keyboard.press('KeyE');
  await page.waitForSelector('.robot-letter textarea');
  await page.locator('.robot-letter textarea').fill('离线失败路径');
  await page.locator('.robot-letter textarea').press('Enter');
  await page.waitForFunction(() => document.querySelector('.slot-letter-error')?.textContent==='机器人不在线');
  await shot('offline-send-error');
  await page.keyboard.press('Escape');
  await page.evaluate(() => (window as any).__robot.ask());
  await page.waitForFunction(() => document.querySelector('.robot-status')?.textContent?.includes('设备 离线'));
  await page.evaluate((yaw) => {(window as any).__office.player.camYaw=yaw+.7;}, ROBOT.rotY);
  await shot('lobby-offline');
  // State projection, no private debug fields in DOM or office state.
  assert.doesNotMatch(await page.locator('body').textContent() ?? '',/PRIVATE_(TRANSCRIPT|TOOL|DEVICE|USAGE|TOP)/);
  checks.push('no gateway transcripts or tool history in page');
  await page.goto(off.base+'/?tb=1');
  await page.waitForFunction(() => !!(window as any).__office);
  await page.waitForSelector('#loading', {state:'hidden'});
  await page.evaluate((p) => {const o=(window as any).__office;o.player.pos.set(p.x,0,p.z);o.player.camYaw=p.yaw;o.player.camPitch=.22;o.player.camDist=3.2;}, near);
  assert.equal(await page.evaluate(() => !!(window as any).__office.office.robot),false);
  assert.equal(await page.locator('.robot-overlay').count(),0);
  await shot('switch-off-no-robot');
  await page.goto(`http://127.0.0.1:${port}/?tb=1`);
  await page.waitForFunction(() => !!(window as any).__office?.store.floor);
  await page.waitForSelector('#loading', {state:'hidden'});
  await page.evaluate((p) => {const o=(window as any).__office;o.player.pos.set(p.x,0,p.z);o.player.camYaw=p.yaw;o.player.camPitch=.22;o.player.camDist=3.2;}, near);
  assert.equal(await page.evaluate(() => !!(window as any).__office.office.robot),false);
  assert.equal(await page.locator('.robot-overlay').count(),0);
  await shot('visitor-no-robot');
  const refused=await page.evaluate(async () => (await fetch('/robot/send',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({text:'visitor'})})).status);
  assert.equal(refused,405);
  checks.push('visitor POST refused');
  await page.goto(on.base+'/?overview&floor=herdr-other&tb=1');
  await page.waitForFunction(() => [...(window as any).__office.store.workers.values()].some((w:any) => w.provider==='grok'));
  const grok=await page.evaluate(() => [...(window as any).__office.store.workers.values()].find((w:any) => w.provider==='grok'));
  assert.equal((grok as any).color,'#4d9de0');
  await shot('herdr-grok-employee');
  const employee = await page.evaluate(() => {
    const o=(window as any).__office;
    const v=[...o.workerViews.values()][0] as any;
    const at=v.model.root.getWorldPosition(o.player.pos.clone());at.y+=1.1;
    o.camera.updateMatrixWorld();at.project(o.camera);
    return {x:(at.x+1)*innerWidth/2,y:(1-at.y)*innerHeight/2};
  });
  await page.mouse.click(employee.x,employee.y);
  await page.waitForSelector('.staff-card');
  await shot('herdr-grok-card');
  checks.push('simulated herdr grok pane uses Grok provider and blue color');
  assert.deepEqual(errors,[]);
  await writeFile(path.join(output,'fake-requests.json'),JSON.stringify(on.calls,null,2));
  await writeFile(path.join(output,'browser-proof.json'),JSON.stringify({checks,errors,simulated:['robot gateway','gbot-http office-test','herdr grok pane'],setup:'debug handle positions camera for screenshots; last approach and E, input, Enter, full reply, say, Esc and close use real browser input'},null,2));
  console.log(JSON.stringify({ok:true,checks,errors}));
} catch (error) {
  await shot('browser-failure');
  await writeFile(path.join(output,'browser-failure.json'),JSON.stringify({error:String(error),checks,state:await page.evaluate(() => {
    const o=(window as any).__office;return {keys:(window as any).__robotKeys,pos:o?.player.pos,camYaw:o?.player.camYaw,lookPitch:o?.player.lookPitch,enabled:o?.player.enabled,active:document.activeElement?.outerHTML.slice(0,200),locked:!!document.pointerLockElement,hint:document.querySelector('#hint')?.textContent,body:document.body.textContent?.slice(-1200)};
  })},null,2));
  throw error;
} finally { await browser.close();await on.close();await off.close();visitor.shutdown(); }

// The actual station chair interaction on a disposable office; movement is positioned by the test fixture.
import { signInFixture } from './review-auth.mjs';
import { chromium } from 'playwright-core';
import { mkdir,writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const [base,out]=process.argv.slice(2);
if(!base||!out||!['localhost','127.0.0.1'].includes(new URL(base).hostname)||new URL(base).port==='4610')throw Error('Disposable office required');
await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,channel:'chromium',args:[...(process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : []), '--force-device-scale-factor=2','--window-size=1440,987']});
const context=await browser.newContext({viewport:null,locale:'zh-CN'});
await signInFixture(context, base);
await context.addInitScript(()=>{localStorage.setItem('agent-office.language','zh-CN');localStorage.setItem('agent-office.profile',JSON.stringify({name:'座椅验收',color:'#4f86f7',look:{skin:2,hair:1,style:0}}));localStorage.setItem('agent-office.settings',JSON.stringify({muted:true,notify:false,view:'first'}));});
const page=await context.newPage();page.setDefaultTimeout(20000);
try{
 await page.goto(base);await page.waitForFunction(()=>window.__office?.net.up&&!document.querySelector('#loading'));
 await page.keyboard.press('Tab');await page.locator('.menu-item').filter({hasText:'设置'}).click();await page.getByRole('tab',{name:'办公楼',exact:true}).click();await page.getByRole('radio',{name:'太空站',exact:true}).click();await page.waitForFunction(()=>window.__office.store.map.pick==='station');await page.locator('#modal-root .close').first().click();
 const id=await page.evaluate(()=>{
  const o=window.__office,seat=o.plan().seating.find(s=>/captain/i.test(s.label));if(!seat)throw Error('Captain chair missing');
  const p=o.player;p.stand();p.setView('first');p.pos.set(seat.x,seat.y??0,seat.z+1.2);p.camYaw=0;p.lookPitch=-0.15;p.updateCamera(true);return seat.id;
 });
 await page.waitForTimeout(800);
 // Click the seat's real scene object, which goes through the same interaction registry as E.
 const xy=await page.evaluate(id=>{const o=window.__office,s=o.plan().seatingById.get(id),p=o.player.pos.clone().set(s.x,(s.y??0)+1,s.z);o.camera.updateMatrixWorld();p.project(o.camera);return{x:(p.x+1)*innerWidth/2,y:(1-p.y)*innerHeight/2};},id);
 await page.mouse.click(xy.x,xy.y);
 await page.waitForFunction(id=>window.__office.player.seat?.seatId===id,id);
 // The reported mixed-language seat status is shown to a colleague in the people panel.
 const colleague=await browser.newContext({viewport:null,locale:'zh-CN'});
 await signInFixture(colleague, base);
 await colleague.addInitScript(()=>{localStorage.setItem('agent-office.language','zh-CN');localStorage.setItem('agent-office.profile',JSON.stringify({name:'座椅旁观',color:'#e08646',look:{skin:1,hair:0,style:1}}));localStorage.setItem('agent-office.settings',JSON.stringify({muted:true,notify:false}));});
 const watching=await colleague.newPage();await watching.goto(base);await watching.waitForFunction(()=>window.__office?.net.up&&!document.querySelector('#loading'));
 await watching.locator('.dock-panel').filter({hasText:'同事'}).click();
 await watching.locator('#people .sub').filter({hasText:'舰长座椅'}).waitFor();
 const status=await watching.locator('#people .sub').filter({hasText:'舰长座椅'}).innerText();assert.doesNotMatch(status,/captain/i);
 await watching.screenshot({path:`${out}/舰长座椅-改后.png`});
 await writeFile(`${out}/result.json`,JSON.stringify({path:'设置 → 太空站 → 点击舰长座椅 → 第二位同事打开同事面板 → 就坐状态',id,status,movement:'浏览器测试定位到椅前；就坐和同事面板通过真实点击入口；两位角色均为测试角色'},null,2));console.log(status);
}finally{await page.evaluate(()=>window.__office?.net.send({t:'map.set',map:'office'})).catch(()=>{});await browser.close();}

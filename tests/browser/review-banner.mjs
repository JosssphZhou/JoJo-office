// Regression through the live app/polling entry. Only the disposable helper's roster supplies fake questions.
import { signInFixture } from './review-auth.mjs';
import { chromium } from 'playwright-core';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
const [base, out, rosterFile] = process.argv.slice(2);
if (!base || !out || !['127.0.0.1','localhost'].includes(new URL(base).hostname) || new URL(base).port === '4610') throw Error('Disposable office required');
await mkdir(out,{recursive:true});
const saved = rosterFile ? await readFile(rosterFile,'utf8') : undefined;
const browser = await chromium.launch({headless:true,channel:'chromium',args:[...(process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : []), '--force-device-scale-factor=2','--window-size=1100,887']});
const context = await browser.newContext({viewport:null,locale:'zh-CN'});
await signInFixture(context, base);
await context.addInitScript(()=>{
 localStorage.setItem('agent-office.profile',JSON.stringify({name:'横幅验收',color:'#4f86f7',look:{skin:2,hair:1,style:0}}));
 localStorage.setItem('agent-office.language','zh-CN');
 localStorage.setItem('agent-office.settings',JSON.stringify({muted:true,notify:false,view:'third'}));
});
const page=await context.newPage(); page.setDefaultTimeout(90000);
const results=[];
try {
 if(saved){
  const rows=JSON.parse(saved); rows.forEach(r=>{r.status='working'; delete r.asking;});
  await writeFile(rosterFile,JSON.stringify(rows));
 }
 await page.goto(base); await page.waitForFunction(()=>window.__office?.net.up&&!document.querySelector('#loading'));
 if(saved) {
  const rows=JSON.parse(saved), project=await page.evaluate(()=>window.__office.store.floors.find(f=>f.name==='3D 办公室')?.id);
  assert.ok(project); await page.evaluate(id=>window.__office.switchFloor(id),project);
 } else {
  const project=await page.evaluate(()=>window.__office.store.floors.find(f=>f.name==='aurora-notes')?.id);
  assert.ok(project); await page.evaluate(id=>window.__office.switchFloor(id),project);
 }
 const read=()=>page.locator('.needs-you-ask').evaluate(el=>{
  const r=el.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(el);
  const raw=[...range.getClientRects()].filter(x=>x.height>0), visible=raw.filter(x=>x.top<r.bottom-1&&x.bottom>r.top+1);
  return {text:el.textContent,title:el.title,lineClamp:getComputedStyle(el).webkitLineClamp,visibleLines:new Set(visible.map(x=>Math.round(x.top))).size,rawLines:new Set(raw.map(x=>Math.round(x.top))).size,whiteSpace:getComputedStyle(el).whiteSpace,width:r.width,height:r.height};
 });
 if(saved) {
  for(const [name,question] of [['两行','请确认本次操作会保留员工的角色名称和已经保存的工作内容，完成修改以后还需要重新检查不同楼层的标签与提示是否都能清楚看见？'],['超长','请确认'+ '本次修改会保留已有功能与工作内容并重新检查员工标签的归属'.repeat(8)+'？']]) {
   const rows=JSON.parse(saved); rows.forEach(r=>{r.status='working'; delete r.asking;});const target=rows.find(r=>r.name&&r.cwd&&r.project);assert.ok(target);target.status='blocked';target.asking=question;
   await writeFile(rosterFile,JSON.stringify(rows));
   await page.waitForFunction(q=>document.querySelector('.needs-you-ask')?.title===q,question);
   const data=await read();assert.equal(data.text,question);assert.equal(data.title,question);assert.equal(data.lineClamp,'2');assert.equal(data.visibleLines,2);
   if(name==='超长')assert.ok(data.rawLines>2);
   await page.locator('.needs-you-ask').hover(); await page.screenshot({path:`${out}/正常-${name}.png`});results.push({name,...data});
  }
 } else {
  await page.locator('.needs-you:not(.hidden)').waitFor();
  if (!await page.locator('.needs-you-ask:visible').count()) {
   const data=await page.evaluate(()=>({body:document.querySelector('.needs-you')?.innerText,identity:window.__office.store.me,waiting:[...window.__office.store.workers.values()].filter(w=>w.status==='needs_input').map(w=>({name:w.name,activity:w.activity,asking:w.asking}))}));
   await page.screenshot({path:`${out}/访客-问题被权限过滤.png`});
   await writeFile(`${out}/blocked.json`,JSON.stringify({reason:'主干的 visitorOutput 删除了访客演示的 activity 和 asking，页面未收到问题正文',...data},null,2));
   throw Error('Visitor question was removed by current main permissions; acceptance blocked');
  }
  const data=await read();assert.equal(data.text,data.title);assert.equal(data.lineClamp,'2');assert.ok(data.visibleLines<=2);assert.ok(data.text.length>0);
  await page.locator('.needs-you-ask').hover();await page.screenshot({path:`${out}/访客-横幅.png`});results.push({name:'访客演示问题',...data});
 }
 await writeFile(`${out}/result.json`,JSON.stringify(results,null,2)); console.log(JSON.stringify(results,null,2));
} finally { if(saved)await writeFile(rosterFile,saved);await browser.close(); }

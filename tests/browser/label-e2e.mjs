// End-to-end acceptance on the task's named Herdr session. All pane lifecycle is synthetic.
import { chromium, _electron } from 'playwright-core';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
const out=process.argv[2];
const fixture=JSON.parse(readFileSync(`${out}/fixture.json`));
assert.equal(fixture.port,4897); assert.match(fixture.session,/^label-study-\d+$/); assert.ok(existsSync(fixture.sock));
process.kill(fixture.parentPid,0);
const desktop=process.env.LABEL_DESKTOP_EXECUTABLE;
const app=desktop ? await _electron.launch({executablePath:desktop,args:['--force-device-scale-factor=2',`--user-data-dir=${out}/desktop-home`],env:{...process.env,AGENT_OFFICE_DESKTOP_PORT:'4897',AGENT_OFFICE_DESKTOP_CONFIG:`${out}/desktop-config.json`,AGENT_OFFICE_DESKTOP_LAUNCHD_LABEL:''}}) : undefined;
const b=app ?? await chromium.launch({headless:true,channel:'chromium',args:['--force-device-scale-factor=2','--window-size=2048,1239','--use-angle=metal','--enable-gpu']});
const records={fixture,errors:[],views:[],motion:[],checks:[]};
let page;
try {
const c=app ? app.context() : await b.newContext({viewport:null});
if(app)await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setContentSize(1440,810));
await c.addInitScript(()=>{
 localStorage.setItem('agent-office.quality','high');
 localStorage.setItem('agent-office.profile',JSON.stringify({name:'标签研究',color:'#4f86f7',look:{skin:2,hair:1,style:0}}));
 localStorage.setItem('agent-office.settings',JSON.stringify({muted:true,notify:false,needsYouSound:'off',view:'third',language:'zh-CN',quality:'high'}));
 localStorage.setItem('agent-office.floor','herdr-all');
});
const p=page=app ? await app.firstWindow() : await c.newPage();
const terminalFrames=new Set();
p.on('websocket',ws=>ws.on('framereceived',frame=>{
 try{const m=JSON.parse(String(frame.payload));if(m.t==='live.frame' && m.data?.includes('标签研究测试员工'))terminalFrames.add(m.workerId);}catch{}
}));
await p.addInitScript(()=>window.addEventListener('pointermove',e=>window.__labelPointer={x:e.clientX,y:e.clientY,target:e.target.tagName,id:e.target.id,focus:document.hasFocus()}));
p.on('pageerror',e=>records.errors.push(e.message));
const frames=(count=12)=>p.evaluate(count=>new Promise(resolve=>{let n=0;function frame(){if(++n===count)resolve();else requestAnimationFrame(frame);}requestAnimationFrame(frame);}),count);
const pose=async(x=-3,z=.5)=>{await p.evaluate(({x,z})=>{const o=window.__office;o.sky.show({hour:11,weather:'clear'});o.player.pos.set(x,0,z);o.player.camYaw=.42;o.player.camPitch=.25;o.player.camDist=3.5;},{x,z});await frames(48);};
const measure=()=>p.evaluate(()=>{
 const o=window.__office;const camera=o.camera; camera.updateMatrixWorld();o.scene.updateMatrixWorld(true);
 const labels=[];
 for(const [id,v] of o.workerViews)for(const s of v.model.root.children){
  if(!s.isSprite || !s.visible)continue;
  const world=s.getWorldPosition(s.position.clone()),ndc=world.clone().project(camera);
  const d=-world.clone().applyMatrix4(camera.matrixWorldInverse).z,scale=s.getWorldScale(s.scale.clone());
  const w=scale.x*camera.projectionMatrix.elements[0]/d*innerWidth/2,h=scale.y*camera.projectionMatrix.elements[5]/d*innerHeight/2;
  const x=(ndc.x+1)*innerWidth/2,y=(1-ndc.y)*innerHeight/2;
  labels.push({id,level:s.name,text:s.userData.text??s.userData.lines,copy:s.userData.copy,center:s.center.toArray(),left:x-w*s.center.x,top:y-h*(1-s.center.y),width:w,height:h,anchor:[x,y],distance:o.player.pos.distanceTo(v.model.root.getWorldPosition(s.position.clone()))});
 }
 return {labels,player:o.player.pos.toArray(),camera:camera.position.toArray(),rotation:camera.rotation.toArray(),pixelRatio:o.renderer.getPixelRatio(),dpr:devicePixelRatio,width:innerWidth,height:innerHeight,workers:o.store.workers.size};
});
async function shot(name){await p.screenshot({path:`${out}/${name}.png`}); const m=await measure();records.views.push({name,...m});return m;}
for(const mode of ['old','new']){
 await p.goto(`http://127.0.0.1:${fixture.port}/${mode==='old'?'?labels=legacy':''}`);
 await p.waitForFunction(()=>window.__office?.net.up,null,{timeout:30000});
 console.log(mode,await p.evaluate(()=>({workers:window.__office.store.workers.size,views:window.__office.workerViews.size,floor:window.__office.store.floor,loading:document.querySelector('#loading')?.textContent,body:document.body.innerText.slice(-400)})));
 await p.waitForFunction(()=>!document.querySelector('#loading') && window.__office.workerViews.size===14,null,{timeout:10000});
 await p.waitForFunction(()=>window.__office.arrivals.walkers.length===0,null,{timeout:90000});
 await pose();await p.mouse.move((await p.evaluate(()=>innerWidth))-18,(await p.evaluate(()=>innerHeight))-20);await frames();
 let m=await shot(`${mode}-crowd`);assert.equal(m.dpr,2);assert.equal(m.pixelRatio,2);
 await p.screenshot({path:`${out}/${mode}-detail.png`,clip:app?{x:100,y:140,width:1240,height:430}:{x:300,y:230,width:1250,height:430}});
 if(mode==='old')continue;
 const attached=m.labels.filter(l=>l.level.startsWith('attached-'));
 assert.ok(attached.length>0);assert.ok(attached.length<=12);
 assert.ok(attached.filter(l=>l.level==='attached-name').length<=4);
 assert.equal(attached.filter(l=>l.level==='attached-card').length,0);
 for(const l of attached){assert.equal(l.center[0],.5);if(l.level!=='attached-card')assert.equal(l.center[1],0);assert.doesNotMatch(JSON.stringify(l.text),/…|\.\.\.|agent-office|·/);}
 records.checks.push('crowd budget; fixed anchor; no automatic cards; no ellipsis');
 const names=m.labels.filter(l=>l.level==='attached-name');
 const target=app ? names.sort((a,b)=>b.anchor[1]-a.anchor[1])[0] : names.find(l=>l.copy?.name==='员工卡片')??names[0];
 assert.ok(target,'a readable employee label is required');
 await p.mouse.move(target.anchor[0],target.top+target.height/2);
 await p.waitForFunction(id=>[...window.__office.workerViews.get(id).model.root.children].some(s=>s.name==='attached-card'&&s.visible),target.id,{timeout:7000});
 m=await shot('new-focus');assert.equal(m.labels.filter(l=>l.level==='attached-card').length,1);
 const card=m.labels.find(l=>l.level==='attached-card');assert.doesNotMatch(JSON.stringify(card.text),/…|\.\.\.|agent-office|·/);
 records.checks.push('hover shows exactly one complete task phrase');
 // Click the visible attached card, through the same canvas employee picking entry used by the user.
 terminalFrames.delete(target.id);
 await p.mouse.click(card.left+card.width/2,card.top+card.height/2);
 await p.locator('.staff-card').waitFor({state:'visible'});
 await p.locator('.staff-term .xterm-screen').waitFor({state:'visible'});
 for(let n=0;n<100 && !terminalFrames.has(target.id);n++)await p.waitForTimeout(100);
 assert.ok(terminalFrames.has(target.id),'live frame belongs to the selected fixture employee');
 await p.waitForFunction(()=>[...document.querySelectorAll('.staff-term *')].some(el=>typeof el.screenText==='function' && el.screenText().includes('标签研究测试员工')),null,{timeout:10000});
 await frames(36);
 records.terminal=await p.evaluate(()=>{const el=document.querySelector('.staff-term .live-view'),host=el.querySelector('.live-host');return{ready:el.dataset.ready,renderer:el.dataset.renderer,screen:el.screenText(),scrollTop:host.scrollTop,scrollHeight:host.scrollHeight,clientHeight:host.clientHeight,canvases:[...el.querySelectorAll('canvas')].map(c=>({w:c.width,h:c.height,rect:c.getBoundingClientRect().toJSON()}))};});
 await shot('new-staff-card');
 records.staffCard=await p.locator('.staff-card').innerText();
 assert.ok(records.staffCard.includes(target.copy.name),'the selected employee identity is present in the staff card');
 await p.keyboard.press('Escape');await p.locator('.staff-card').waitFor({state:'hidden'});
 records.checks.push('click opens correct employee card and live fixture terminal; Escape closes');
 await p.evaluate(()=>document.exitPointerLock());await p.mouse.move((await p.evaluate(()=>innerWidth))-18,(await p.evaluate(()=>innerHeight))-20);
 await pose(1,9);await frames();m=await shot('new-far');
 assert.equal(m.labels.filter(l=>l.level==='attached-name'||l.level==='attached-card').length,0);
 records.checks.push('far view contains status icons only');
 await pose();await p.mouse.move((await p.evaluate(()=>innerWidth))-18,(await p.evaluate(()=>innerHeight))-20);
 for(let i=0;i<12;i++){await pose(-3+i*.04,.5);const sample=await measure();records.motion.push(sample);for(const l of sample.labels.filter(l=>l.level.startsWith('attached-'))){assert.equal(l.center[0],.5);if(l.level!=='attached-card')assert.equal(l.center[1],0);}}
 await shot('new-walk');records.checks.push('12 walking samples: zero lateral or vertical label displacement from anchor');
 // Failure of the short-copy derivation: retain honest fallback, rather than invent or truncate a title.
 const unknown=await p.evaluate(()=>[...window.__office.workerViews].find(([id])=>(window.__office.store.workers.get(id)?.title||window.__office.store.workers.get(id)?.name||'').includes('无法可靠'))?.[0]);
 assert.ok(unknown,'the long-title failure fixture must be present');
 if(unknown){
  await p.evaluate(id=>{const o=window.__office,v=o.workerViews.get(id);const at=v.model.root.getWorldPosition(v.model.root.position.clone());o.player.pos.set(at.x,0,at.z+3);o.player.camYaw=0;o.player.camPitch=.25;o.player.updateCamera(true);},unknown);await frames(48);
  const at=await p.evaluate(id=>{const o=window.__office,v=o.workerViews.get(id),s=v.model.root.children.find(s=>s.name==='attached-name');const pos=s.getWorldPosition(s.position.clone()).project(o.camera);return{x:(pos.x+1)*innerWidth/2,y:(1-pos.y)*innerHeight/2-12};},unknown);
  await p.mouse.move(at.x,at.y);await p.waitForFunction(id=>window.__office.workerViews.get(id).model.root.children.some(s=>s.name==='attached-icon'&&s.visible),unknown,{timeout:7000});m=await shot('new-unknown-title');
  records.unknown=await p.evaluate(id=>window.__office.workerViews.get(id).model.root.children.find(s=>s.name==='attached-name').userData.copy,unknown);
  assert.equal(records.unknown.name,'');assert.equal(records.unknown.sentence,'');
  assert.deepEqual(m.labels.filter(l=>l.id===unknown).map(l=>l.level),['attached-icon']);
  records.checks.push('unknown long title stays icon-only even when focused');
 }
 // Real observer refusal: there is no local spawn side effect, even from a forged UI request.
 await p.evaluate(()=>window.__office.net.send({t:'worker.spawn',deskId:'desk-1'}));
 await p.waitForFunction(()=>document.querySelector('.ui-toast')?.textContent.includes('此处为只读'),null,{timeout:10000});
 await frames(10);await shot('new-refused');records.refusal=await p.locator('.ui-toast').innerText();
 assert.equal(await p.evaluate(()=>window.__office.store.workers.size),14);
 records.checks.push('observer rejects worker.spawn; roster remains 14');
}
if(app){
 await pose();await p.mouse.move((await p.evaluate(()=>innerWidth))-18,(await p.evaluate(()=>innerHeight))-20);
 const video=`${out}/video-frames`;mkdirSync(video,{recursive:true});
 records.video={seconds:15,frames:[],path:video};
 const start=Date.now();let i=0,held;
 while(Date.now()-start<15000){
   const elapsed=Date.now()-start;
   const direction=Math.floor(elapsed/666)%2===0?'d':'a';
   if(direction!==held){if(held)await p.keyboard.up(held);await p.keyboard.down(direction);held=direction;}
   await p.screenshot({path:`${video}/${String(i++).padStart(4,'0')}.png`});
   records.video.frames.push({ms:Date.now()-start,player:await p.evaluate(()=>window.__office.player.pos.toArray())});
   await p.waitForTimeout(Math.max(0,i*333-(Date.now()-start)));
 }
 await p.keyboard.up('d');await p.keyboard.up('a');
 const startPosition=records.video.frames[0].player;
 const travel=Math.max(...records.video.frames.map(f=>Math.hypot(...f.player.map((x,i)=>x-startPosition[i]))));
 assert.ok(travel>.5 && travel<5,'walk visibly along the aisle without leaving the comparison area');
 records.video.maxDisplacement=travel;
 records.checks.push('own packaged Electron client: 15 seconds of window frames with movement');
}
const pair=records.views.filter(v=>v.name.endsWith('-crowd'));
assert.equal(pair.length,2);
for(let i=0;i<3;i++)assert.ok(Math.abs(pair[0].camera[i]-pair[1].camera[i])<.002,'old and new camera positions must match');
assert.deepEqual(records.errors,[]);
console.log(JSON.stringify({checks:records.checks,views:records.views.map(v=>({name:v.name,labels:v.labels.length})),errors:records.errors}));
} catch(error) {
 records.failure=String(error);
 if(page){records.failureState=await page.evaluate(()=>({pointer:window.__labelPointer,url:location.href,body:document.body.innerText,workers:window.__office?.store.workers.size,views:window.__office?.workerViews.size,floor:window.__office?.store.floor})).catch(()=>null);await page.screenshot({path:`${out}/failure-debug.png`}).catch(()=>{});}
 throw error;
} finally {writeFileSync(`${out}/e2e.json`,JSON.stringify(records,null,2));await b.close();}

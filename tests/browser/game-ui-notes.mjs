// Real page and scene canvases on the disposable fake office; no real herdr panes are used.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
const [base, out, tag = 'after', mode = 'boards'] = process.argv.slice(2);
if (!base || !out || !['localhost', '127.0.0.1'].includes(new URL(base).hostname)) throw Error('Disposable office required');
await mkdir(out, { recursive: true });
const results = [], errors = [];
for (const lang of ['zh-CN', 'en']) {
 const browser = await chromium.launch({ headless: true, channel: 'chromium', args: ['--force-device-scale-factor=2', '--window-size=1440,987'] });
 try {
  const context = await browser.newContext({ viewport: null, locale: lang });
  await context.addInitScript(lang => {
   localStorage.setItem('agent-office.language', lang);
   localStorage.setItem('agent-office.profile', JSON.stringify({name:'补充验收',color:'#4f86f7',look:{skin:2,hair:1,style:0}}));
   localStorage.setItem('agent-office.settings', JSON.stringify({muted:true,notify:false,view:'first'}));
   window.__painted = new WeakMap();
   const rect = CanvasRenderingContext2D.prototype.fillRect;
   CanvasRenderingContext2D.prototype.fillRect = function(x,y,w,h) {
    if(x===0&&y===0&&w===this.canvas.width&&h===this.canvas.height)window.__painted.set(this.canvas,new Set());
    return rect.call(this,x,y,w,h);
   };
   const draw = CanvasRenderingContext2D.prototype.drawImage;
   CanvasRenderingContext2D.prototype.drawImage = function(source,...args) {
    if(source instanceof HTMLCanvasElement && args.length===4 && args[0]===0 && args[1]===0 && args[2]===this.canvas.width && args[3]===this.canvas.height)
     window.__painted.set(this.canvas,new Set(window.__painted.get(source)??[]));
    return draw.call(this,source,...args);
   };
   const fill = CanvasRenderingContext2D.prototype.fillText;
   CanvasRenderingContext2D.prototype.fillText = function(text, ...args) {
    let texts = window.__painted.get(this.canvas);
    if (!texts) window.__painted.set(this.canvas, texts = new Set());
    texts.add(String(text));
    return fill.call(this, text, ...args);
   };
  }, lang);
  const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
  if(mode==='native')assert.ok((await context.request.post(`${base}/api/login`,{data:{password:process.env.OFFICE_TEST_PASSWORD}})).ok());
  await page.goto(base);
  await page.waitForFunction(mode => window.__office?.net.up && !document.querySelector('#loading') && (mode==='native'||window.__office.store.floors.some(f => f.workers > 0)),mode);
  await page.locator('.elevator .close').click({timeout:2000}).catch(()=>{});
  if(mode!=='native') {
   await page.evaluate(() => {const o=window.__office,f=o.store.floors.find(f=>f.workers>0); if(o.store.floor!==f.id)o.switchFloor(f.id);});
   await page.waitForFunction(() => window.__office.workerViews.size > 0);
  }
  await page.waitForTimeout(3000);
  assert.equal(await page.evaluate(() => devicePixelRatio), 2);
  await page.mouse.move(720,450);
  const face = async (kind, distance) => page.evaluate(({kind,distance}) => {
   const o=window.__office,p=o.player;
   let mesh;
   if(kind==='expand') o.scene.traverse(n=>{if(n.userData.interact?.kind==='expand')n.traverse(child=>{if(child.material?.map?.image)mesh=child;});});
   else if(kind==='linear')o.office.whiteboard.group.traverse(n=>{if(n.material?.map?.image)mesh=n;});
   else mesh=o.office.boardMeshes[kind];
   if(!mesh)throw Error(`Missing scene mesh ${kind}`);
   const at=mesh.getWorldPosition(p.pos.clone());
   const normal=p.pos.clone().set(0,0,1).applyQuaternion(mesh.getWorldQuaternion(mesh.quaternion.clone()));
   p.stand();p.setView('first');p.pos.copy(at).addScaledVector(normal,distance);p.pos.y=0;
   p.camYaw=Math.atan2(normal.x,normal.z);p.lookPitch=Math.atan2(at.y-1.4,distance);p.updateCamera(true);
   return {texts:[...(window.__painted.get(mesh.material.map.image)??[])], at:{x:at.x,y:at.y,z:at.z}};
  }, {kind,distance});
  const shot = async name => {await page.waitForTimeout(600);await page.screenshot({path:`${out}/${name}-${lang}-${tag}.png`});};
  const sign=await face('expand',2.1);await shot('01-准星与黄牌');
  if(tag!=='before') {
   assert.equal(await page.locator('.look-hint').count(),0);
   assert.deepEqual(sign.texts,[lang==='en'?'Room to grow':'可扩建区域']);
   if(mode==='native') {
    const hint=await page.locator('#hint').innerText();assert.ok(hint.includes('E'));assert.ok(hint.includes(lang==='en'?'2 more desks':'2 张桌子'));
   }
  }
  if(mode==='native') {
   await page.keyboard.press('KeyE');await page.locator('#modal-root .expand').waitFor();await shot('04-扩建窗口');await page.keyboard.press('Escape');
   results.push({lang,sign});continue;
  }
  const boards={};
  for(const kind of ['issues','pulls','queue','services','linear']) {
   boards[kind]=await face(kind,kind==='services'?7:6);await shot(`02-${kind}`);
   if(tag!=='before') {
    if(kind==='services') assert.deepEqual(boards[kind].texts,[lang==='en'?'No web servers running':'没有运行中的网页服务']);
    else if(kind==='linear')assert.ok(!boards[kind].texts.some(t=>/暂无条目|No issues|对应的 Linear|No Linear project|Loading Linear|载入 Linear/.test(t)));
    else assert.deepEqual(boards[kind].texts,kind==='queue'?[lang==='en'?'Task queue':'任务队列']:[]);
   }
  }
  // Enter the service board through its actual interaction, and close it by Esc.
  await face('services',2);await page.waitForTimeout(600);await page.keyboard.press('KeyE');
  await page.locator('#modal-root .ui-empty').waitFor();await shot('03-服务窗口');
  if(tag!=='before')assert.equal(await page.locator('#modal-root .ui-note').count(),0);
  await page.keyboard.press('Escape');
  results.push({lang,sign,boards,crosshair:await page.locator('#crosshair').innerText()});
 } finally {await browser.close();}
}
await writeFile(`${out}/result-${tag}.json`,JSON.stringify({results,errors},null,2));
assert.deepEqual(errors,[]);
console.log(JSON.stringify({languages:results.map(r=>r.lang),errors}));

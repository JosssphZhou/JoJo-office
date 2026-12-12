// Real UI entry points on a disposable office. Employees and future away state are explicit fixtures.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
const [base, out, tag = 'after'] = process.argv.slice(2);
if (!base || !out || !['localhost', '127.0.0.1'].includes(new URL(base).hostname)) throw Error('Disposable local office required');
await mkdir(out, { recursive: true });
const checks = [], errors = [];
for (const lang of ['zh-CN', 'en']) {
 const browser = await chromium.launch({ headless: true, channel: 'chromium', args: ['--force-device-scale-factor=2', '--window-size=1440,987'] });
 try {
 const context = await browser.newContext({ viewport: null, locale: lang });
 await context.addInitScript((lang) => {
  localStorage.setItem('agent-office.language', lang);
  localStorage.setItem('agent-office.profile', JSON.stringify({ name: '验收 {0} $&', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
  localStorage.setItem('agent-office.settings', JSON.stringify({ muted: true, notify: false, view: 'third' }));
 }, lang);
 const page = await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror', e => errors.push(e.message));
 const shot = async name => { await page.waitForTimeout(500);await page.screenshot({ path: `${out}/${name}-${lang}-${tag}.png` }); };
 await page.goto(base);
 await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'));
 if (process.env.OFFICE_TEST_PASSWORD && await page.locator('#password').count()) throw Error('Use the fake office for this script');
 await page.locator('.elevator .close').click({timeout:1500}).catch(()=>{});
 await page.waitForFunction(()=>window.__office.store.floors.some(f=>f.workers>0));
 await page.evaluate(()=>{const o=window.__office,f=o.store.floors.find(f=>f.workers>0);if(o.store.floor!==f.id)o.switchFloor(f.id);});
 await page.waitForFunction(()=>window.__office.workerViews.size>0);
 const oReady = await page.evaluate(() => ({w:innerWidth,h:innerHeight,dpr:devicePixelRatio}));
 assert.deepEqual(oReady,{w:1440,h:900,dpr:2});
 const menu = async label => {await page.keyboard.press('Tab');await page.locator('.menu-item').filter({hasText:label}).first().click();};
 const close = async () => {await page.locator('#modal-root .close').first().click();};
 await menu(lang==='en'?'Settings':'设置');
 await shot('03-个人设置');
 await page.getByRole('tab',{name:lang==='en'?'Sound & voice':'声音与语音',exact:true}).click();
 await shot('02-提醒音');
 await page.getByRole('tab',{name:lang==='en'?'Building':'办公楼',exact:true}).click();
 await shot('02-地图说明');
 await page.getByRole('radio',{name:lang==='en'?'Space station':'太空站',exact:true}).click();
 await page.waitForFunction(()=>window.__office.store.map.pick==='station');
 if(tag!=='before') {
  const text=await page.locator('.ui-toast').last().innerText();assert.ok(text.includes(lang==='en'?'Space station':'太空站'));if(lang==='zh-CN')assert.ok(!text.includes('changed the building')); checks.push(`${lang}: real map broadcast translated`);
 }
 await close();
 await shot('04-地图广播');
 await page.evaluate(()=>{ const o=window.__office,p=o.player,hd=o.plan().herald;p.stand();p.setView('first');p.pos.set(hd.x,0,hd.z+3);p.camYaw=0;p.lookPitch=0; });
 await shot('02-大副提示');
 await menu(lang==='en'?'Controls':'操作说明');
 if(tag!=='before')assert.equal(await page.locator('.help-text').filter({hasText:lang==='en'?'front door':'一楼大门'}).count(),0);
 const owl=page.locator('.help-text').filter({hasText:lang==='en'?'owl':'雪鸮'});await owl.scrollIntoViewIfNeeded();await shot('05-信鸮说明');
 await close();
 await page.evaluate(()=> {window.__office.store.away={name:'验收',status:{state:'here',since:Date.now()}};});
 await menu(lang==='en'?'Controls':'操作说明');
 if(tag!=='before') {
  const door=page.locator('.help-text').filter({hasText:lang==='en'?'front door':'一楼大门'});await door.scrollIntoViewIfNeeded();await shot('06-外出说明');assert.equal(await door.count(),1);checks.push(`${lang}: help shows away rows only with away state`);
 } else await shot('06-外出说明');
 await close();
 await menu(lang==='en'?'Settings':'设置');await page.getByRole('tab',{name:lang==='en'?'You':'个人',exact:true}).click();await page.getByRole('button',{name:lang==='en'?'Change your look & name':'更改外观和名字',exact:true}).click();await shot('07-角色描边');await close();
 await menu(lang==='en'?'Settings':'设置');
 await page.getByRole('tab',{name:lang==='en'?'Building':'办公楼',exact:true}).click();
 await page.getByRole('radio',{name:lang==='en'?'Office':'办公室',exact:true}).click();await page.waitForFunction(()=>window.__office.store.map.pick==='office');await close();
 await page.waitForFunction(()=>window.__office.workerViews.size>0);
 await page.waitForTimeout(3500);
 await page.evaluate(()=>{const o=window.__office,p=o.player,v=[...o.workerViews.values()][1],at=v.model.root.getWorldPosition(p.pos.clone());p.stand();p.setView('first');p.pos.set(at.x,0,at.z+1.6);p.camYaw=0;p.lookPitch=-0.15;});
 await shot('08-标签与HUD');
 await page.goto(`${base}/join`);await shot('01-英文错误');
 if(tag!=='before'){const txt=await page.locator('body').innerText();assert.ok(!txt.includes('Ask whoever'));checks.push(`${lang}: invalid invitation failure has no advice`);}
 } finally {await browser.close();}
}
assert.deepEqual(errors,[]);
await writeFile(`${out}/result-${tag}.json`,JSON.stringify({checks,errors},null,2));
console.log(JSON.stringify({checks,errors}));

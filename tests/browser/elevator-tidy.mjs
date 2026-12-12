import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const [base,out,tag='after']=process.argv.slice(2);
if(!base||!out||!process.env.OFFICE_TEST_PASSWORD||new URL(base).hostname!=='127.0.0.1')throw Error('Disposable office only');
await mkdir(out,{recursive:true});
for(const lang of ['zh-CN','en']){
 const b=await chromium.launch({headless:true,channel:'chromium',args:['--force-device-scale-factor=2','--window-size=1440,987']});
 try{
 const c=await b.newContext({viewport:null,locale:lang});
 await c.addInitScript(lang=>{localStorage.setItem('agent-office.language',lang);localStorage.setItem('agent-office.profile',JSON.stringify({name:'验收',color:'#4f86f7',look:{skin:2,hair:1,style:0}}));},lang);
 const p=await c.newPage();await p.goto(base+'/login?tb=1');await p.locator('#password').fill(process.env.OFFICE_TEST_PASSWORD);await p.locator('#submit').click();await p.waitForFunction(()=>window.__office?.net.up&&!document.querySelector('#loading'));
 await p.locator('.elevator .close').click({timeout:1000}).catch(()=>{});
 await p.keyboard.press('Tab');await p.locator('.menu-item').filter({hasText:lang==='en'?'Elevator':'电梯'}).first().click();await p.locator('.elevator').waitFor();await p.waitForTimeout(1000);
 // Keep the repository picker local: its cached list is a fixture, and no clone is requested.
 await p.evaluate(()=>{const o=window.__office;o.store.repos={...o.store.repos,list:[{name:'demo/ui',private:false}],loading:false,error:undefined,at:Date.now()};});
 await p.getByRole('button',{name:lang==='en'?'Add a project':'添加项目',exact:true}).click();
 await p.getByRole('button',{name:lang==='en'?'Change folder':'更改目录',exact:true}).waitFor();
 await p.screenshot({path:`${out}/02-电梯-${lang}-${tag}.png`});
 if(tag!=='before')assert.ok(!(await p.locator('.elevator').innerText()).includes(lang==='en'?"this machine's gh login":'用这台机器的 gh 登录'));
 }finally{await b.close();}
}
console.log('Elevator copy inspected in both languages');

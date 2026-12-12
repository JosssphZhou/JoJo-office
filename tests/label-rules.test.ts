import test from 'node:test';
import assert from 'node:assert/strict';
import { arrange, overlaps, type Box } from '../src/client/features/label-layout/layout.js';
import { chooseLabels, type Candidate } from '../src/client/features/label-layout/policy.js';
import { labelCopy, labelDetails } from '../src/client/features/label-layout/content.js';
const viewport = {left:0,top:0,width:1000,height:700};
const box = (left=300,top=250,width=130,height=32):Box=>({left,top,width,height});
const worker = (id:string, patch:Partial<Candidate>={}):Candidate=>({id,distance:5,asking:false,waiting:0,focus:false,name:box(),icon:box(350,258,24,24),card:box(270,200,190,82),...patch});

test('crowded labels stay at their own anchors; legacy fixture actually drifts',()=>{
  const tags=Array.from({length:14},(_,i)=>worker(`w${i}`));
  const old=arrange(tags.map(t=>({...t,away:5,depth:5,pinned:undefined})),new Set(),[],viewport);
  assert.ok([...old.values()].some(p=>p.name && p.name.top!==250),'fixture reproduces the old vertical displacement');
  const before=JSON.stringify(tags);
  const placed=chooseLabels([...tags],new Map(),[],viewport);
  assert.equal(JSON.stringify(tags),before);
  assert.equal(placed.size,1,'only one label fits at this anchor; no alternative rows');
});
test('walking near a crowd never opens task cards without focus, and text has a strict budget',()=>{
  const tags=Array.from({length:14},(_,i)=>worker(`w${i}`,{name:box(i*66,100,60),icon:box(i*66,110,24,24)}));
  const placed=chooseLabels(tags,new Map(),[],viewport);
  assert.equal([...placed.values()].filter(v=>v==='name').length,4);
  assert.equal([...placed.values()].filter(v=>v==='card').length,0);
  assert.equal(placed.size,12);
});
test('a waiting employee wins a collision and tiny movement keeps incumbent text',()=>{
  const chosen=chooseLabels([worker('a'),worker('b',{asking:true})],new Map(),[],viewport);
  assert.equal(chosen.get('b'),'name'); assert.equal(chosen.has('a'),false);
  const held=chooseLabels([worker('a',{distance:5.01}),worker('b',{distance:5.02})],new Map([['b','name']]),[],viewport);
  assert.equal(held.get('b'),'name');
});
test('screen-edge and HUD obstruction never clamp a label away from its owner',()=>{
  assert.equal(chooseLabels([worker('a')],new Map(),[box(0,0,1000,700)],viewport).size,0);
  assert.equal(chooseLabels([worker('a',{name:box(-100),icon:box(-10,250,24,24)})],new Map(),[],viewport).size,0);
});
test('a face farther from the camera than the employee cannot hide its raised hand',()=>{
  // Third-person probe at the long table: a01 sits behind a03, so its face lands on a03's icon.
  const page={left:8,top:8,width:1264,height:617};
  const a03=worker('a03',{distance:9.26,depth:9.26,asking:true,icon:box(527.8,188.1,29.8,23.4)});
  const own={...box(533.7,224.3,21,21),depth:9.26}, behind={...box(547.8,203.4,18.2,18.2),depth:10.71};
  assert.equal(chooseLabels([{...a03}],new Map(),[own,behind],page).get('a03'),'icon');
  assert.equal(chooseLabels([{...a03}],new Map(),[own,{...behind,depth:8}],page).has('a03'),false,'a nearer face stays protected');
});
test('a raised hand that would sit on a farther face steps aside, off that face and nearer its owner',()=>{
  const page={left:8,top:8,width:1264,height:617};
  const a03=worker('a03',{distance:9.26,depth:9.26,asking:true,icon:box(527.8,188.1,29.8,23.4)});
  const own={...box(533.7,224.3,21,21),depth:9.26}, behind={...box(547.8,203.4,18.2,18.2),depth:10.71};
  const shifts=new Map<string,{dx:number;dy:number}>();
  assert.equal(chooseLabels([{...a03}],new Map(),[own,behind],page,shifts).get('a03'),'icon');
  const s=shifts.get('a03');
  assert.ok(s,'the hand moved');
  const moved={...a03.icon,left:a03.icon.left+s.dx,top:a03.icon.top+s.dy};
  assert.equal(overlaps(moved,behind,6),false,'off the face behind');
  assert.equal(overlaps(moved,own,6),false,'off its own face');
  assert.ok(Math.hypot(s.dx,s.dy)<=behind.width+6,'no further than one face');
  const clear=new Map<string,{dx:number;dy:number}>();
  chooseLabels([{...a03}],new Map(),[own],page,clear);
  assert.equal(clear.size,0,'with nobody behind, the hand stays at its anchor');
});
test('long source titles are rewritten as whole concepts, unknown ones get an honest fallback',()=>{
  const w={name:'员工卡片只保留当前任务和必要操作',headLabel:{name:'员工卡片',task:'精简员工卡片操作'},status:'working' as const};
  assert.deepEqual(labelCopy(w),{name:'员工卡片',status:'工作中',sentence:'精简员工卡片操作'});
  const unknown=labelCopy({...w,headLabel:undefined,name:'agent-office-老板herdr接口之外无法识别的新工作'});
  // A recognisable topic gets an editorial phrase; never path fragments or ellipses.
  assert.doesNotMatch(unknown.name,/…|\.\.\.|agent-office|·/);
  const absent=labelCopy({...w,headLabel:undefined,name:'a_very_long_machine_identifier'});
  assert.equal(absent.name,''); assert.equal(absent.sentence,'');
});

test('a server-cropped unknown title is not mistaken for a complete task sentence',()=>{
  const title='需要特别长但无法可靠概括的新任务名称以及其他补充要求';
  const copy=labelCopy({name:'fixture',topic:[...title].slice(0,18).join(''),title,status:'working'});
  assert.equal(copy.sentence,'');
});

test('focused cards retain PR, handoff, role and lost workspace information',()=>{
  const facts=labelDetails({name:'员工',status:'working',duty:'review',staff:{stage:'returned'},lost:{branch:'gone'},pr:{number:42,url:'https://example.com/pull/42',state:'open',checks:'fail'}});
  for(const fact of ['审查','已交回','工作区已失效','PR 42 检查失败']) assert.ok(facts.includes(fact));
});

test('empty server labels and stale numbered labels cannot resurrect raw titles or placeholders',()=>{
 for(const name of ['', '员工1', '员工１２', '员工一']) {
  const copy=labelCopy({name:'旧标题',topic:'旧短名',title:'读取并执行任务书',headLabel:{name,task:'任务待补充'},status:'working'});
  assert.deepEqual(copy,{name:'',status:'工作中',sentence:''});
 }
 assert.deepEqual(labelCopy({name:'s123-review1-sol',status:'working'}),{name:'审查',status:'工作中',sentence:''});
 assert.deepEqual(labelCopy({name:'窗格',headLabel:{name:'开发',task:''},status:'needs_input'}),{name:'开发',status:'需要你',sentence:''});
 assert.equal(labelCopy({name:'窗格',headLabel:{name:'开发',task:'修复员工标签'},status:'needs_input',asking:'permission'}).sentence,'等待你的许可');
});
test('unnamed employees stay icons even when near or focused and do not consume text slots',()=>{
 const unnamed=worker('unknown',{hasName:false,focus:true});
 const named=Array.from({length:4},(_,i)=>worker(`named${i}`,{name:box(i*140,100,130),icon:box(i*140,110,24,24)}));
 const chosen=chooseLabels([unnamed,...named],new Map([['unknown','card']]),[],viewport);
 assert.equal(chosen.get('unknown'),'icon');
 assert.equal([...chosen.values()].filter(v=>v==='name').length,4);
});

test('an English page shows English names and short tasks whole, never paths, model names or Chinese fallbacks',async t=>{
 const { setLanguage } = await import('../src/client/i18n/index.js');
 setLanguage('en'); t.after(()=>setLanguage('zh-CN'));
 assert.deepEqual(labelCopy({name:'a01',topic:'Fix login bug',title:'Fix login bug',headLabel:{name:'',task:''},status:'working'}),{name:'a01',status:'Working',sentence:'Fix login bug'});
 assert.equal(labelCopy({name:'a03',title:'Review PR 12',headLabel:{name:'',task:''},status:'needs_input'}).sentence,'Waiting for your answer');
 for(const title of ['src/app.ts','claude-opus-5-5','Refactor the payment retry queue handler']) {
  const copy=labelCopy({name:'a04',topic:title,title,headLabel:{name:'',task:''},status:'working'});
  assert.deepEqual([copy.name,copy.sentence],['a04',''],title);
 }
 assert.equal(labelCopy({name:'s123-review1-sol',title:'zsh',headLabel:{name:'审查',task:''},status:'working'}).name,'Review');
 assert.equal(labelCopy({name:'agent_office_x',title:'Task a03',status:'working'}).name,'');
 const named=labelCopy({name:'a05',title:'some long english title nobody summarised',headLabel:{name:'员工卡片',task:'处理员工卡片'},status:'working'});
 assert.deepEqual([named.name,named.sentence],['员工卡片',''],'the server-made Chinese task never reaches an English page');
 assert.equal(labelCopy({name:'a06',title:'Fix login bug | example-app',headLabel:{name:'',task:''},status:'working'}).sentence,'Fix login bug');
 assert.equal(labelCopy({name:'主对话',mainPane:true,title:'主对话',headLabel:{name:'主对话',task:''},status:'idle'}).name,'Main chat');
});

test('an English page hides versioned model titles and names but keeps ordinary English words',async t=>{
 const { setLanguage } = await import('../src/client/i18n/index.js');
 setLanguage('en'); t.after(()=>setLanguage('zh-CN'));
 for(const title of ['GPT6','Qwen3','claude4','gpt-6.1-sol']) await t.test(title,()=>{
  assert.deepEqual(labelCopy({name:'a01',title,headLabel:{name:'',task:''},status:'working'}),{name:'a01',status:'Working',sentence:''});
  assert.deepEqual(labelCopy({name:title,title,status:'working'}),{name:'',status:'Working',sentence:''});
 });
 for(const title of ['Fix login bug','group','gptools']) {
  assert.deepEqual(labelCopy({name:'a01',title,status:'working'}),{name:'a01',status:'Working',sentence:title});
 }
 for(const name of ['group','gptools']) assert.equal(labelCopy({name,status:'working'}).name,name);
});

test('model words in Chinese tasks are hidden only on English pages, from every task source',async t=>{
 const { setLanguage } = await import('../src/client/i18n/index.js');
 t.after(()=>setLanguage('zh-CN'));
 for(const task of ['修复GPT登录','修复GPT6登录','修复Qwen3登录','修复claude4登录']) await t.test(task,()=>{
  for(const source of [{headLabel:{name:'登录修复',task},title:task},{task:{name:task,summary:task}},{title:task}]) {
   const w={name:'登录修复',status:'working' as const,...source};
   setLanguage('en'); assert.equal(labelCopy(w).sentence,'');
   setLanguage('zh-CN'); assert.deepEqual(labelCopy(w),{name:'登录修复',status:'工作中',sentence:task});
  }
 });
 for(const task of ['修复登录','修复group登录','修复gptools登录']) {
  setLanguage('en'); assert.equal(labelCopy({name:'a01',title:task,status:'working'}).sentence,task);
 }
 setLanguage('en');
 assert.equal(labelCopy({name:'a01',title:'Fix login bug',headLabel:{name:'登录修复',task:'修复GPT登录'},status:'working'}).sentence,'Fix login bug');
});

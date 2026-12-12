import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { HeadLabels } from '../src/server/herdr/head-labels.js';
import { Namer } from '../src/server/herdr/naming.js';
import { IssueTitles, issueSight, pipelinePane } from '../src/server/herdr/issue-titles.js';

test('long dispatch labels reach the namer whole; changed labels never reuse stale names and failures are rate limited',async()=>{
 let now=0,calls=0,reply:string|null='员工卡片';
 const label='员工卡片只保留当前任务和必要操作';
 const n=new Namer({now:()=>now,name:async i=>{calls++;assert.equal(i.label,calls===1?label:'三只狗不叠在同一个位置');return reply;}});
 const s={key:'pane',name:'s12-dev-codex',displayAgent:label,title:'读取并执行任务书',workspace:'repo',cwd:'/x',tail:async()=>''};
 n.consider(s);await n.idle();assert.equal(n.topic(s),'员工卡片');
 reply=null;s.displayAgent='三只狗不叠在同一个位置';assert.equal(n.topic(s),undefined);
 n.consider(s);await n.idle();n.consider(s);await n.idle();assert.equal(calls,2);
 now=120001;reply='宠物布局';n.consider(s);await n.idle();assert.equal(n.topic(s),'宠物布局');
});
test('fallbacks prefer a whole pane or tab label, then task title, then role; unknown workers stay unnamed',()=>{
 const n=new HeadLabels(), source='这个长标题没有足够依据概括不能简单切掉后面的部分';
 assert.deepEqual(n.for('a',undefined,source),{name:'',task:''});
 assert.equal(n.for('a',undefined,source,{labels:['员工卡片'],roles:['s123-review1-sol']}).name,'员工卡片');
 assert.equal(n.for('a',undefined,'访客接口',{labels:['员工卡片'],roles:['s123-review1-sol']}).name,'员工卡片');
 assert.equal(n.for('a','会议空间',source,{labels:['员工卡片']}).name,'会议空间');
 assert.equal(n.for('a',undefined,'访客接口',{roles:['s123-review1-sol']}).name,'访客接口');
 for(const [agent,name] of [['s123-dev-codex','开发'],['s123-review1-sol','审查'],['调研窗格','调研'],['herdr-manager','经理']]) {
  assert.deepEqual(n.for(agent,undefined,source,{roles:[agent]}),{name,task:''});
 }
 assert.equal(n.for('unrelated',undefined,source,{roles:['preview-device']} ).name,'');
 assert.equal(n.for('a','员工卡片',source).task,'处理员工卡片');
 assert.equal(n.for('b','员工卡片',source).name,'员工卡片','duplicates keep their meaning instead of becoming numbers');
});
test('old numbered caches are ignored after restart and fallback evidence can improve',t=>{
 const dir=mkdtempSync(path.join(tmpdir(),'head-labels-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));const file=path.join(dir,'names.json');
 const source='这个长标题没有足够依据概括不能简单切掉后面的部分';
 writeFileSync(file,JSON.stringify({serial:9,names:{a:{name:'员工1',source},b:{name:'员工9',source}}}));
 const n=new HeadLabels(file);
 assert.deepEqual(n.for('a',undefined,source),{name:'',task:''});
 assert.deepEqual(n.for('b',undefined,source,{roles:['review']}),{name:'审查',task:''});
 const improved=n.for('a',undefined,source,{labels:['员工卡片']});
 assert.deepEqual(improved,{name:'员工卡片',task:''});
 assert.deepEqual(new HeadLabels(file).for('a',undefined,source,{labels:['员工卡片']}),improved);
});
test('pipeline roles use the issue title rather than the machine agent name, and missing issues fail safely',async t=>{
 assert.deepEqual(pipelinePane('s900-t729-review1-sol'),{issue:729,duty:'review'});
 const dir=mkdtempSync(path.join(tmpdir(),'issue-labels-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 writeFileSync(path.join(dir,'herdr-pipeline-office.json'),JSON.stringify({specs:{one:{spec_issue:900,title:'规格：办公室标签',tasks:[{issue:729,title:'修复：员工标签'}]}}}));
 let calls=0;const titles=new IssueTitles({stateDir:dir,read:async()=>{calls++;return '';}});
 assert.equal(issueSight(titles,'s900-t729-review1-sol',{github:'owner/office',pipeline:'office'}).label,'员工标签');
 assert.equal(calls,0);
 assert.equal(issueSight(titles,'s730-dev-codex',{github:'owner/office'}).pending,true);
 await titles.idle();assert.equal(issueSight(titles,'s730-dev-codex',{github:'owner/office'}).label,undefined);assert.equal(calls,1);
});

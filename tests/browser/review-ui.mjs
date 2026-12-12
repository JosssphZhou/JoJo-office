// Runs the review handoff's real browser paths and floor matrix. Invoke the runner through testq.
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
const [normal, visitor, out] = process.argv.slice(2);
const regionsOnly = process.argv.includes('--regions');
if (!normal || !visitor || !out) throw Error('review-ui.mjs <normal> <visitor> <evidence-folder>');
await mkdir(out,{recursive:true});
const env={...process.env};for(const key of Object.keys(env))if(key.startsWith('HERDR_'))delete env[key];
const results=[];
async function run(name,script,args){
 const log=[]; console.log(`START ${name}`);
 const code=await new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[`tests/browser/${script}.mjs`,...args],{env,stdio:['ignore','pipe','pipe']});
  for(const stream of [child.stdout,child.stderr])stream.on('data',data=>{log.push(data.toString());process.stdout.write(data);});
  child.on('error',reject);child.on('exit',resolve);
 });
 await writeFile(`${out}/${name}.log`,log.join(''));results.push({name,code});await writeFile(`${out}/${regionsOnly?'regions-matrix':'matrix'}.json`,JSON.stringify(results,null,2));
 console.log(`END ${name}: ${code}`);
}
if (!regionsOnly) {
 await run('完整路径','review-copy',[normal,`${out}/完整路径`,'after']);
 await run('访客横幅','review-banner',[visitor,`${out}/访客横幅`]);
}
for(const [name,base,floor,places] of [
 ['大厅',normal,'大厅','hud,first,overview,menu,card,settings,elevator'],
 ['3D办公室',normal,'3D 办公室','hud,first,overview,menu,card,settings,elevator'],
 ['阁楼',normal,'阁楼','hud,first,overview'],
 ['天台',normal,'天台','hud,first,overview'],
 ['车库',normal,'车库','hud,first,overview'],
 ['访客大厅',visitor,'访客模式','hud,first,overview,menu,card,settings,elevator'],
 ['访客笔记',visitor,'aurora-notes','hud,first,overview'],
 ['访客网店',visitor,'sample-shop','hud,first,overview'],
 ['访客后端',visitor,'trail-api','hud,first,overview'],
])if (!regionsOnly || ['阁楼','天台','车库'].includes(name)) await run(name,'readability',[base,`${out}/${name}`,places,'--floor',floor]);
process.exitCode=results.every(r=>r.code===0)?0:1;

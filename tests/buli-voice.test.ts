import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, writeFileSync, chmodSync, existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomBytes } from 'node:crypto';
import { Auth } from '../src/server/auth.js';
import { requestHandler } from '../src/server/http/router.js';
import { routes } from '../src/server/http/routes/index.js';
import { lanRequest } from '../src/server/lan-visitor/http.js';
import type { Ctx } from '../src/server/office/context.js';
import type { Accounts } from '../src/server/accounts.js';
import { NO_FEATURES } from '../src/shared/features.js';
import { isBuliCall } from '../src/shared/buli-voice.js';
import { Dog } from '../src/server/dog.js';
import type { DogState } from '../src/shared/dog.js';
import type { PetFeeling } from '../src/shared/petmood.js';

const endpoint = '/api/pets/buli/voice';
test('a keyword inside a spoken sentence never wakes Buli', () => {
  assert.equal(isBuliCall({ keyword: true, text: '不理。', seconds: .7 }), true);
  // Qwen repeating its vocabulary prompt for a lone name over background noise.
  assert.equal(isBuliCall({ keyword: true, text: '宠物狗的名字是不理。', seconds: .6 }), true);
  assert.equal(isBuliCall({ keyword: true, text: '宠物狗的名字是不理', seconds: .22 }), false);
  assert.equal(isBuliCall({ keyword: true, text: '宠物狗的名字是不理你', seconds: .9 }), false);
  for (const text of ['我不理你', '不理解', '不理他了', '不理，过来', '不离']) {
    assert.equal(isBuliCall({ keyword: true, text, seconds: 1 }), false, text);
  }
  assert.equal(isBuliCall({ keyword: false, text: '不理', seconds: .7 }), false);
  assert.equal(isBuliCall({ keyword: true, text: '不理', seconds: 8 }), false);
});

test('real voice HTTP entrance refuses visitor channels and audio before starting recognition', async t => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'buli-voice-test-'));
  const marker = path.join(home, 'recognition-started');
  const executable = path.join(home, 'python');
  writeFileSync(executable, `#!${process.execPath}
const fs=require('node:fs'), readline=require('node:readline');
fs.writeFileSync(${JSON.stringify(marker)}, 'started');
console.log(JSON.stringify({ready:true}));
readline.createInterface({input:process.stdin}).on('line',()=>console.log(JSON.stringify({keyword:true,text:'不理',seconds:.7})));
`);
  chmodSync(executable, 0o700);
  const old = process.env.AGENT_OFFICE_BULI_VOICE_PYTHON;
  process.env.AGENT_OFFICE_BULI_VOICE_PYTHON = executable;
  const auth = new Auth(randomBytes(32), randomBytes(16), 'secret', {} as Accounts);
  let summons = 0;
  const client = { id: 'owner', localObserver: true, peer: { floor: 'floor', x: 0, y: 0, z: 0, rotY: 0 } };
  // Each call by name is two orders: look round, then come.
  const floor = { id: 'floor', dog: { direct() { summons++; return true; }, here: () => [0, 0], outside: () => [0, 0], view: () => ({}) } };
  const ctx = { cfg: { source:'herdr', host:'127.0.0.1', port:0 }, auth, clients:new Map([['owner',client]]), floorOf:()=>floor, features:NO_FEATURES } as unknown as Ctx;
  const server = http.createServer(requestHandler(ctx, routes));
  server.listen(0,'127.0.0.1'); await new Promise<void>(r=>server.once('listening',r));
  ctx.cfg.port=(server.address() as import('node:net').AddressInfo).port;
  const base=`http://127.0.0.1:${ctx.cfg.port}`;
  const cookie=auth.cookie({headers:{host:`127.0.0.1:${ctx.cfg.port}`}} as http.IncomingMessage,auth.issue(),false).split(';')[0];
  const ask=(body:unknown,headers={})=>fetch(base+endpoint,{method:'POST',headers:{cookie,'content-type':'application/json',...headers},body:JSON.stringify(body)});
  t.after(async()=>{
    await ask({action:'close',peer:'owner'});
    await new Promise<void>(r=>server.close(()=>r()));
    if(old===undefined) delete process.env.AGENT_OFFICE_BULI_VOICE_PYTHON;else process.env.AGENT_OFFICE_BULI_VOICE_PYTHON=old;
    rmSync(home,{recursive:true,force:true});
  });
  const audio={action:'audio',peer:'owner',pcm:Buffer.alloc(32000).toString('base64')};
  for (const body of [{action:'open',peer:'owner'},audio]) {
    assert.equal((await ask(body,{'x-forwarded-for':'192.168.1.8'})).status,403);
    assert.equal((await ask(body,{origin:'https://evil.test'})).status,403);
    assert.equal(existsSync(marker),false);
  }
  const lan=http.createServer(lanRequest(ctx));lan.listen(0,'127.0.0.1');await new Promise<void>(r=>lan.once('listening',r));
  try {
    for(const body of [{action:'open'},audio]) assert.equal((await fetch(`http://127.0.0.1:${(lan.address() as import('node:net').AddressInfo).port}`+endpoint,{method:'POST',body:JSON.stringify(body)})).status,403);
    assert.equal(existsSync(marker),false);
  }finally{await new Promise<void>(r=>lan.close(()=>r()));}
  const open=await ask({action:'open',peer:'owner'}); assert.equal(open.status,200);assert.equal((await open.json()).ready,true);
  assert.equal(existsSync(marker),true);
  const response=await ask(audio);assert.equal(response.status,200);assert.equal((await response.json()).wake,true);assert.equal(summons,2);
  assert.equal((await ask(audio,{'x-forwarded-for':'192.168.1.8'})).status,403);assert.equal(summons,2);
  client.localObserver=false;
  assert.equal((await ask(audio)).status,403);assert.equal(summons,2);
  // 4610 has a password, so the boss's own page there is signed in rather than an unsigned local observer.
  Object.assign(client,{authenticated:()=>true,desktopName:'Studio'});
  assert.equal((await ask(audio)).status,200,'the signed-in owner page on this computer is heard');
  Object.assign(client,{authenticated:undefined,desktopName:undefined});
  client.localObserver=true;
  await ask({action:'close',peer:'owner'});
  assert.equal((await ask(audio)).status,409,'a closed channel no longer consumes audio');
});

test('the mood director cannot turn Buli round while it answers its name', (t) => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'buli-voice-dog-'));
  let last: DogState | undefined;
  const dog = new Dog('herdr-all', home, { people: () => [], workers: () => [], send: (d) => { last = d; } });
  t.after(() => { dog.stop(); rmSync(home, { recursive: true, force: true }); });
  const feeling = { mood: 'happy', trigger: 'returned', place: 'stay', confidence: 1 } as const;
  assert.equal(dog.direct({ to: { at: [2, 3], face: 0 }, act: 'sit', hurry: true, call: true, holdMs: 60_000, feeling }), true);
  // What PetMoods sends on its own schedule (src/server/petmood/director.ts).
  assert.equal(dog.direct({ to: { at: [-6, -4] }, act: 'nap', hurry: false, holdMs: 75_000, feeling: { ...feeling, mood: 'sleepy' } }), false);
  assert.deepEqual(last?.path.at(-1), [2, 3]);
});

test('called by name, Buli stays with whoever is talking to it after each pat instead of wandering off', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  t.mock.method(Math, 'random', () => 0.5);
  const home = mkdtempSync(path.join(os.tmpdir(), 'buli-voice-dog-'));
  let last: DogState | undefined;
  const king = { id: 'king', name: '国王', floor: 'herdr-all', x: 2, y: 0, z: 4.4, rotY: Math.PI, moving: false };
  const dog = new Dog('herdr-all', home, { people: () => [king] as never, workers: () => [], send: (d) => { last = d; } });
  t.after(() => { dog.stop(); rmSync(home, { recursive: true, force: true }); });
  const feeling = { mood: 'happy', trigger: 'returned', place: 'stay', confidence: 1 } as const;
  dog.direct({ to: { at: [2, 3], face: 0 }, act: 'sit', hurry: true, call: true, holdMs: 60_000, feeling });
  t.mock.timers.tick(20_000);
  assert.equal(dog.pet(king as never), true);
  // A pat alone has it tag along for 10 to 20 s at most; called by name it is still there after 25.
  for (let i = 0; i < 250; i++) t.mock.timers.tick(100);
  assert.equal(last?.following, 'king');
});

test('Buli turns to the caller as soon as the keyword model hears its name, before the slower check of the call', async t => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'buli-voice-heard-'));
  const executable = path.join(home, 'python');
  // Like recognizer.py: the keyword result at once, the whole-call check (Qwen, about half a second warm) later.
  writeFileSync(executable, `#!${process.execPath}
const readline=require('node:readline');
console.log(JSON.stringify({ready:true}));
readline.createInterface({input:process.stdin}).on('line',()=>{console.log(JSON.stringify({heard:true}));setTimeout(()=>console.log(JSON.stringify({keyword:true,text:'不理',seconds:.7})),1500);});
`);
  chmodSync(executable, 0o700);
  const old = process.env.AGENT_OFFICE_BULI_VOICE_PYTHON;
  process.env.AGENT_OFFICE_BULI_VOICE_PYTHON = executable;
  const auth = new Auth(randomBytes(32), randomBytes(16), 'secret', {} as Accounts);
  const orders: { t: number; act: string; at: [number, number]; face?: number; feeling?: PetFeeling }[] = [];
  const feeling: PetFeeling = { mood: 'bored', trigger: 'routine', place: 'stay', confidence: .9 };
  const client = { id: 'owner', localObserver: true, peer: { floor: 'floor', x: 0, y: 0, z: 0, rotY: 0 } };
  const floor = { id: 'floor', dog: { direct(o: { act: string; to: { at: [number, number]; face?: number }; feeling?: PetFeeling }) { orders.push({ t: Date.now(), act: o.act, at: o.to.at, face: o.to.face, feeling: o.feeling }); return true; }, here: () => [3, 4], outside: () => [3, 4], view: () => ({ feeling }) } };
  const ctx = { cfg: { source:'herdr', host:'127.0.0.1', port:0 }, auth, clients:new Map([['owner',client]]), floorOf:()=>floor, features:NO_FEATURES } as unknown as Ctx;
  const server = http.createServer(requestHandler(ctx, routes));
  server.listen(0,'127.0.0.1'); await new Promise<void>(r=>server.once('listening',r));
  ctx.cfg.port=(server.address() as import('node:net').AddressInfo).port;
  const cookie=auth.cookie({headers:{host:`127.0.0.1:${ctx.cfg.port}`}} as http.IncomingMessage,auth.issue(),false).split(';')[0];
  const ask=(body:unknown)=>fetch(`http://127.0.0.1:${ctx.cfg.port}`+endpoint,{method:'POST',headers:{cookie,'content-type':'application/json'},body:JSON.stringify(body)});
  t.after(async()=>{
    await ask({action:'close',peer:'owner'});
    await new Promise<void>(r=>server.close(()=>r()));
    if(old===undefined) delete process.env.AGENT_OFFICE_BULI_VOICE_PYTHON;else process.env.AGENT_OFFICE_BULI_VOICE_PYTHON=old;
    rmSync(home,{recursive:true,force:true});
  });
  assert.equal((await (await ask({action:'open',peer:'owner'})).json()).ready,true);
  const sent = Date.now();
  const answer = ask({action:'audio',peer:'owner',pcm:Buffer.alloc(32000).toString('base64')});
  await new Promise(r=>setTimeout(r,700));
  assert.equal(orders.length,1,'it reacts while the call is still being checked');
  const [turn] = orders;
  assert.ok(turn.t-sent < 700);
  assert.equal(turn.act,'wag');
  assert.ok(Math.abs(turn.face!-Math.atan2(0-turn.at[0],0-turn.at[1])) < 1e-9,'it faces the caller');
  assert.ok(Math.hypot(turn.at[0]-3,turn.at[1]-4) < 1.5,'it stays where it is until the call is confirmed');
  assert.equal((await (await answer).json()).wake,true);
  assert.equal(orders.length,2);
  assert.equal(orders[1].act,'sit','then it runs over and sits');
  assert.deepEqual(orders.map(o => o.feeling), [feeling, feeling], 'neither keyword reaction nor confirmed wake invents happy news');
});

test('while a call is still being checked the mood director cannot take Buli away, and a check that says no lets it go at once', { timeout: 20_000 }, async t => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'buli-voice-slow-'));
  const executable = path.join(home, 'python');
  // The keyword model hears the name at once; the check says it was not a call, 4 s later the first time (Qwen on a
  // busy machine), under a second the second time.
  writeFileSync(executable, `#!${process.execPath}
const readline=require('node:readline');
let n=0;
console.log(JSON.stringify({ready:true}));
readline.createInterface({input:process.stdin}).on('line',()=>{n++;console.log(JSON.stringify({heard:true}));setTimeout(()=>console.log(JSON.stringify({keyword:true,text:'我不理你',seconds:1})),n===1?4000:800);});
`);
  chmodSync(executable, 0o700);
  const old = process.env.AGENT_OFFICE_BULI_VOICE_PYTHON;
  process.env.AGENT_OFFICE_BULI_VOICE_PYTHON = executable;
  const dog = new Dog('herdr-all', home, { people: () => [], workers: () => [], send: () => {} });
  const auth = new Auth(randomBytes(32), randomBytes(16), 'secret', {} as Accounts);
  const client = { id: 'owner', localObserver: true, peer: { floor: 'floor', x: 0, y: 0, z: 0, rotY: 0 } };
  const floor = { id: 'floor', dog };
  const ctx = { cfg: { source:'herdr', host:'127.0.0.1', port:0 }, auth, clients:new Map([['owner',client]]), floorOf:()=>floor, features:NO_FEATURES } as unknown as Ctx;
  const server = http.createServer(requestHandler(ctx, routes));
  server.listen(0,'127.0.0.1'); await new Promise<void>(r=>server.once('listening',r));
  ctx.cfg.port=(server.address() as import('node:net').AddressInfo).port;
  const cookie=auth.cookie({headers:{host:`127.0.0.1:${ctx.cfg.port}`}} as http.IncomingMessage,auth.issue(),false).split(';')[0];
  const ask=(body:unknown)=>fetch(`http://127.0.0.1:${ctx.cfg.port}`+endpoint,{method:'POST',headers:{cookie,'content-type':'application/json'},body:JSON.stringify(body)});
  t.after(async()=>{
    await ask({action:'close',peer:'owner'});
    await new Promise<void>(r=>server.close(()=>r()));
    dog.stop();
    if(old===undefined) delete process.env.AGENT_OFFICE_BULI_VOICE_PYTHON;else process.env.AGENT_OFFICE_BULI_VOICE_PYTHON=old;
    rmSync(home,{recursive:true,force:true});
  });
  // What PetMoods sends on its own schedule (src/server/petmood/director.ts).
  const mood = () => dog.direct({ to: { at: [-6, -4] }, act: 'nap', hurry: false, holdMs: 75_000, feeling: { mood: 'sleepy', trigger: 'returned', place: 'stay', confidence: 1 } });
  assert.equal((await (await ask({action:'open',peer:'owner'})).json()).ready,true);
  const audio = () => ask({action:'audio',peer:'owner',pcm:Buffer.alloc(32000).toString('base64')});
  const slow = audio();
  await new Promise(r=>setTimeout(r,3500));
  assert.equal(dog.view().act,'wag','it still wags at the caller');
  assert.equal(mood(),false,'the mood director cannot take it away while the call is still being checked');
  assert.equal((await (await slow).json()).wake,false);
  const quick = audio();
  assert.equal((await (await quick).json()).wake,false);
  assert.equal(mood(),true,'once the check says it was not its name, the mood director has it again at once');
});

test('Buli looks round at the caller before it runs over, even when the keyword model never turned it', async t => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'buli-voice-look-'));
  const executable = path.join(home, 'python');
  // Only the whole-call check answers: the keyword model's early hit, which turns it round, never came.
  writeFileSync(executable, `#!${process.execPath}
const readline=require('node:readline');
console.log(JSON.stringify({ready:true}));
readline.createInterface({input:process.stdin}).on('line',()=>console.log(JSON.stringify({keyword:true,text:'不理',seconds:.7})));
`);
  chmodSync(executable, 0o700);
  const old = process.env.AGENT_OFFICE_BULI_VOICE_PYTHON;
  process.env.AGENT_OFFICE_BULI_VOICE_PYTHON = executable;
  const auth = new Auth(randomBytes(32), randomBytes(16), 'secret', {} as Accounts);
  const orders: { t: number; act: string; at: [number, number]; face?: number }[] = [];
  const client = { id: 'owner', localObserver: true, peer: { floor: 'floor', x: 0, y: 0, z: 0, rotY: 0 } };
  // Standing at (3, 4) looking down +z, away from the caller at the origin.
  const floor = { id: 'floor', dog: { direct(o: { act: string; to: { at: [number, number]; face?: number } }) { orders.push({ t: Date.now(), act: o.act, at: o.to.at, face: o.to.face }); return true; }, here: () => [3, 4], outside: () => [3, 4], view: () => ({ path: [[3, 4]], speed: 0, elapsed: 0, face: 0 }) } };
  const ctx = { cfg: { source:'herdr', host:'127.0.0.1', port:0 }, auth, clients:new Map([['owner',client]]), floorOf:()=>floor, features:NO_FEATURES } as unknown as Ctx;
  const server = http.createServer(requestHandler(ctx, routes));
  server.listen(0,'127.0.0.1'); await new Promise<void>(r=>server.once('listening',r));
  ctx.cfg.port=(server.address() as import('node:net').AddressInfo).port;
  const cookie=auth.cookie({headers:{host:`127.0.0.1:${ctx.cfg.port}`}} as http.IncomingMessage,auth.issue(),false).split(';')[0];
  const ask=(body:unknown)=>fetch(`http://127.0.0.1:${ctx.cfg.port}`+endpoint,{method:'POST',headers:{cookie,'content-type':'application/json'},body:JSON.stringify(body)});
  t.after(async()=>{
    await ask({action:'close',peer:'owner'});
    await new Promise<void>(r=>server.close(()=>r()));
    if(old===undefined) delete process.env.AGENT_OFFICE_BULI_VOICE_PYTHON;else process.env.AGENT_OFFICE_BULI_VOICE_PYTHON=old;
    rmSync(home,{recursive:true,force:true});
  });
  assert.equal((await (await ask({action:'open',peer:'owner'})).json()).ready,true);
  assert.equal((await (await ask({action:'audio',peer:'owner',pcm:Buffer.alloc(32000).toString('base64')})).json()).wake,true);
  assert.deepEqual(orders.map(o=>o.act),['wag','sit'],'first it turns round where it is, then it runs over');
  const [turn, run] = orders;
  assert.ok(Math.hypot(turn.at[0]-3,turn.at[1]-4) < 1.5,'it turns where it stands');
  assert.ok(Math.abs(turn.face!-Math.atan2(0-turn.at[0],0-turn.at[1])) < 1e-9,'it faces the caller');
  assert.ok(run.t-turn.t >= 200,'it gives its face time to come round before it sets off');
  assert.ok(run.t-turn.t < 400,`it sets off within 0.4 s of turning (took ${run.t-turn.t} ms)`);
});

test('called by name, Buli runs over flat out, not at the pace it keeps up with someone', (t) => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'buli-voice-run-'));
  let last: DogState | undefined;
  const dog = new Dog('herdr-all', home, { people: () => [], workers: () => [], send: (d) => { last = d; } });
  t.after(() => { dog.stop(); rmSync(home, { recursive: true, force: true }); });
  const feeling = { mood: 'happy', trigger: 'returned', place: 'stay', confidence: 1 } as const;
  assert.equal(dog.direct({ to: { at: [-12, 5], face: 0 }, act: 'sit', hurry: true, call: true, holdMs: 60_000, feeling }), true);
  assert.ok(last!.speed >= 3.4, `legs going at ${last!.speed} m/s`);
});

test('called from close by, Buli keeps running over when the talk bar opening pats it on the way', (t) => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'buli-voice-pat-'));
  let last: DogState | undefined;
  const king = { id: 'king', name: '国王', floor: 'herdr-all', x: 0, y: 0, z: 0, rotY: 0, moving: false };
  const dog = new Dog('herdr-all', home, { people: () => [king] as never, workers: () => [], send: (d) => { last = d; } });
  t.after(() => { dog.stop(); rmSync(home, { recursive: true, force: true }); });
  const feeling = { mood: 'happy', trigger: 'returned', place: 'stay', confidence: 1 } as const;
  const from = dog.here();
  // Called from under 3.5 m away, it is close enough to be patted the moment the bar opens.
  Object.assign(king, { x: from[0] + 3, z: from[1] });
  assert.equal(dog.direct({ to: { at: [from[0] + 1.6, from[1]], face: Math.PI / 2 }, act: 'sit', hurry: true, call: true, holdMs: 60_000, feeling }), true);
  dog.pet(king as never);
  assert.equal(last?.act, 'sit', 'still on its way to sit in front of the caller');
  assert.ok(last!.speed > 0);
});

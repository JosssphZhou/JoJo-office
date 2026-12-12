import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { NO_FEATURES, featuresFromEnv } from '../src/shared/features.js';
import { ROBOT_PATH } from '../src/shared/robot.js';
import { routesFor } from '../src/server/http/routes/index.js';
import { providerOf } from '../src/server/herdr/mapping.js';
import { localRequest } from '../src/server/herdr/mode.js';
import { startVisitorServer, VISITOR_DEFAULTS } from '../src/server/visitor/server.js';
import { robotFixture, freeRobotPort } from './support/robot-office.js';

test('herdr grok panes use the existing Grok provider instead of custom', () => {
  assert.equal(providerOf({ pane_id:'test:pG',workspace_id:'test',agent:'grok' }), 'grok');
});

const post = (base: string, path: string, body: unknown, headers: Record<string,string> = {}) => fetch(base+path, {method:'POST',headers:{origin:base,'content-type':'application/json',...headers},body:JSON.stringify(body)});

test('real observer entry filters gateway data, sends the test bot a message, keeps the full reply and speaks only on explicit POST', async t => {
  const f = await robotFixture(); t.after(() => f.close());
  const status = await (await fetch(f.base+ROBOT_PATH.status)).json();
  assert.deepEqual(status, {gateway:true,device:{connected:true,batteryPct:73},gemini:{connected:true},wake_gate:{state:'listening'},audio:{tts_active:false}});
  assert.doesNotMatch(JSON.stringify(status),/PRIVATE/);
  const res = await post(f.base,ROBOT_PATH.send,{text:'测试完整路径',bot:'not-permitted'});
  assert.equal(res.status,200);
  const reply = await res.json();
  assert.equal(reply.text,f.text);
  assert.deepEqual(f.calls.map(c => c.path),['/send']);
  assert.deepEqual(f.calls[0].body,{bot:'office-test',text:'测试完整路径'});
  assert.equal((await post(f.base,ROBOT_PATH.say,{text:'任意文字'})).status,410);
  const say = await post(f.base,ROBOT_PATH.say,{replyId:reply.replyId});
  assert.equal(say.status,200);
  const frame = f.calls[1].body as any;
  assert.equal(frame.type,'mcp');
  assert.equal(frame.payload.method,'tools/call');
  assert.deepEqual(frame.payload.params,{name:'say',arguments:{text:f.text}});
  assert.equal(f.calls.length,2);
  f.connected(false);
  assert.equal((await post(f.base,ROBOT_PATH.send,{text:'离线失败路径'})).status,409);
  assert.equal((await post(f.base,ROBOT_PATH.say,{replyId:reply.replyId})).status,409);
  assert.equal(f.calls.length,2);
});

test('real observer entry rejects foreign origin, missing origin, spoofed host, forwarded peer and overlong body without upstream writes', async t => {
  const f = await robotFixture(); t.after(() => f.close());
  for (const headers of [{origin:'https://other.example'}, {origin:''}, {'sec-fetch-site':'cross-site'}, {'x-forwarded-for':'127.0.0.1'}, {forwarded:'for=127.0.0.1'}, {host:'other.example'}, {'content-type':'text/plain'}]) {
    for (const path of [ROBOT_PATH.send,ROBOT_PATH.say]) {
      const status = await new Promise<number>((resolve,reject) => {
        const req = http.request(f.base+path,{method:'POST',headers:{origin:f.base,'content-type':'application/json',...headers}},res => {res.resume();resolve(res.statusCode!);});
        req.on('error',reject);req.end(JSON.stringify({text:'refused',replyId:'none'}));
      });
      assert.equal(status,403,JSON.stringify(headers));
    }
  }
  assert.equal((await post(f.base,ROBOT_PATH.send,{text:'x'.repeat(2001)})).status,413);
  assert.equal((await post(f.base,ROBOT_PATH.send,{text:'x'.repeat(10000)})).status,413);
  assert.equal((await post(f.base,ROBOT_PATH.send,{text:''})).status,400);
  assert.deepEqual(f.calls,[]);
  const req = {socket:{remoteAddress:'203.0.113.1'},headers:{host:new URL(f.base).host,origin:f.base}} as http.IncomingMessage;
  assert.equal(localRequest(req,{port:Number(new URL(f.base).port)} as never),false);
});

test('native office requires a real login as well as local same-origin, and speech is scoped to the sending session', async t => {
  const f = await robotFixture({native:true}); t.after(() => f.close());
  assert.ok(f.cookie);
  for (const path of Object.values(ROBOT_PATH)) {
    const res = path === ROBOT_PATH.status ? await fetch(f.base+path) : await post(f.base,path,{text:'hello'});
    assert.equal(res.status,403);
  }
  const reply = await (await post(f.base,ROBOT_PATH.send,{text:'hello'},{cookie:f.cookie})).json();
  assert.equal(reply.ok,true);
  const login = await fetch(f.base+'/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({password:'robot-fixture'})});
  const other = (login.headers.get('set-cookie') ?? '').split(';')[0];
  assert.equal((await post(f.base,ROBOT_PATH.say,{replyId:reply.replyId},{cookie:other})).status,410);
  assert.equal((await post(f.base,ROBOT_PATH.say,{replyId:reply.replyId},{cookie:f.cookie})).status,200);
  assert.equal((await post(f.base,ROBOT_PATH.send,{text:'hello'},{cookie:f.cookie,origin:'https://other.example'})).status,403);
});

test('upstream failures become short typed errors without leaking upstream paths, and never trigger implicit speech', async t => {
  const f=await robotFixture();t.after(() => f.close());
  f.failBot(true);
  const failed=await (await post(f.base,ROBOT_PATH.send,{text:'failure'})).json();
  assert.deepEqual(failed,{ok:false,error:'failed'});
  assert.doesNotMatch(JSON.stringify(failed),/PRIVATE/);
  f.failBot(false);
  const reply=await (await post(f.base,ROBOT_PATH.send,{text:'hello'})).json();
  f.failSay(true);
  assert.deepEqual(await (await post(f.base,ROBOT_PATH.say,{replyId:reply.replyId})).json(),{ok:false,error:'failed'});
  assert.equal(f.calls.filter(c => c.path==='say').length,1);
});

test('disabled robot routes are absent and the visitor server cannot call any robot route', async t => {
  assert.equal(featuresFromEnv({}).robot,false);
  assert.equal(featuresFromEnv({AGENT_OFFICE_ROBOT:'1'}).robot,true);
  assert.equal(routesFor(NO_FEATURES).filter(r => Object.values(ROBOT_PATH).includes(r.path as any)).length,0);
  const off=await robotFixture({off:true});t.after(() => off.close());
  for (const path of Object.values(ROBOT_PATH)) {
    const res=path===ROBOT_PATH.status ? await fetch(off.base+path) : await post(off.base,path,{text:'hello'});
    assert.equal(res.status,path===ROBOT_PATH.status ? 404 : 403);
  }
  const port=await freeRobotPort();
  const visitor=await startVisitorServer({...VISITOR_DEFAULTS,host:'127.0.0.1',port,publicDir:off.office.publicDir});
  t.after(() => visitor.shutdown());
  const base=`http://127.0.0.1:${port}`;
  assert.match(await (await fetch(base+'/')).text(),/"robot":false/);
  for (const path of Object.values(ROBOT_PATH)) {
    const res=path===ROBOT_PATH.status ? await fetch(base+path) : await post(base,path,{text:'hello'});
    assert.equal(res.status,path===ROBOT_PATH.status ? 404 : 405);
  }
  assert.deepEqual(off.calls,[]);
});

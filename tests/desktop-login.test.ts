import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync, existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import WebSocket from 'ws';
import { lanOffice } from './support/lan-visitor-office.js';

test('desktop token signs in the configured boss once, binds the name, and cannot cross into the visitor listener', async () => {
  const office = await lanOffice();
  try {
    const base = `http://127.0.0.1:${office.port}`;
    const file = path.join(os.homedir(), '.local/state/agent-office-desktop', `${office.port}.json`);
    assert.ok(existsSync(file), 'a local named herdr office publishes a private desktop token');
    assert.equal(statSync(file).mode & 0o777, 0o600);
    const { token } = JSON.parse(readFileSync(file, 'utf8'));
    const exchange = (headers = {}, url = base) => fetch(url + '/desktop-login', { method: 'POST', headers: { 'content-type': 'application/json', origin: url, ...headers }, body: JSON.stringify({ token }) });
    assert.equal((await exchange({ 'x-forwarded-for': '192.168.1.4' })).status, 403);
    assert.equal((await exchange({ origin: 'https://hostile.example' })).status, 403);
    const success = await exchange();
    assert.equal(success.status, 200);
    assert.deepEqual(await success.json(), { ok: true, name: '老板' });
    const cookie = success.headers.get('set-cookie')!.split(';')[0];
    assert.ok(success.headers.get('set-cookie')!.includes('HttpOnly; SameSite=Lax'));
    assert.equal((await exchange()).status, 410, 'replaying a consumed token fails');
    assert.ok(JSON.parse(readFileSync(file, 'utf8')).token !== token, 'the next desktop launch has a fresh token');
    const ws = new WebSocket(base.replace('http:', 'ws:') + '/ws?name=Forged', { headers: { origin: base, cookie } });
    const messages: any[] = [];
    const welcome: any = await new Promise((resolve, reject) => { ws.on('message', raw => { const msg = JSON.parse(raw.toString()); messages.push(msg); if (msg.t === 'welcome') resolve(msg); }); ws.once('error', reject); });
    const me = welcome.peers.find((p: any) => p.id === welcome.you);
    assert.equal(me.name, '老板');
    assert.equal(welcome.me.visitor, false);
    ws.send(JSON.stringify({ t: 'profile', name: 'Forged' }));
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(messages.find(m => m.t === 'peer.update')?.peer.name, '老板');
    ws.close();
    const lan = `http://127.0.0.1:${office.lanPort}`;
    assert.equal((await exchange({}, lan)).status, 403);
    assert.equal((await fetch(lan + '/api/term/anything', { headers: { cookie } })).status, 403);
    const stranger = await fetch(base + '/api/whoami', { headers: { cookie } });
    assert.equal((await stranger.json() as any).me.account.name, '老板');
  } finally { await office.cleanup(); }
});


test('an office without a configured king does not publish desktop credentials or sign in a request', async () => {
  const office = await lanOffice(undefined, { king: '' });
  try {
    const file = path.join(os.homedir(), '.local/state/agent-office-desktop', `${office.port}.json`);
    assert.equal(existsSync(file), false);
    const base = `http://127.0.0.1:${office.port}`;
    const response = await fetch(base + '/desktop-login', { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ token: 'forged' }) });
    assert.equal(response.status, 410);
    assert.equal(response.headers.getSetCookie().some(cookie => cookie.startsWith('ao_session_')), false);
    const who: any = await (await fetch(base + '/api/whoami')).json();
    assert.equal(who.me.account, undefined);
    assert.equal(who.me.admin, false);
  } finally { await office.cleanup(); }
});

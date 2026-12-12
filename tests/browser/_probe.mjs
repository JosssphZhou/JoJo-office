import { chromium } from 'playwright-core';
const b = await chromium.launch({ headless: true, channel: 'chromium' });
const c = await b.newContext({viewport:{width:1440,height:1000}}); await c.addInitScript(() => { localStorage.setItem('agent-office.profile', JSON.stringify({ name: 'x', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } })); localStorage.setItem('agent-office.settings', JSON.stringify({ muted: true, notify: false, view: 'third' })); }); const p = await c.newPage(); p.on('pageerror', e => console.log('ERR', e.message));
await p.goto('http://127.0.0.1:4698'); await p.waitForTimeout(6000);
console.log(await p.evaluate(() => ({up: window.__office?.net.up, loading: !!document.querySelector('#loading'), workers: [...(window.__office?.store.workers.values() ?? [])].map(w => [w.id, w.name, w.createdBy]), screens: [...window.__office.store.screens.entries()].map(([k, s]) => [k, JSON.stringify(s.lines).slice(0, 200)])})));
await b.close();

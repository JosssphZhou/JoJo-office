import assert from 'node:assert/strict';
import test from 'node:test';
import { writeFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { awayOffice } from './support/away-office.js';

const HOUR = 3600000;
for (const state of ['idle', 'out', 'ride', 'smoke'] as const) {
  test(`automation input keeps ${state}; removing the mark permits the next input`, async t => {
    const o = await awayOffice(t, { restore: { state, source: 'office', since: 1800000000000, until: null } });
    const mark = path.join(o.home, '自动验收中');
    writeFileSync(mark, JSON.stringify({ pane: '验收窗格', started_at: o.now() }));
    await o.idle(130000);
    await o.idle(1000);
    await o.idle(1000);
    assert.equal(o.status().state, state);
    assert.equal((await (await fetch(o.base + '/away')).json()).state, state);
    unlinkSync(mark);
    await o.idle(1000);
    assert.equal(o.status().state, 'here');
  });
}
for (const [name, content] of [
  ['absent', undefined], ['expired', JSON.stringify({ pane: '旧验收', started_at: 1800000000000 - 2 * HOUR - 1 })],
  ['broken', '{broken'], ['invalid timestamp', JSON.stringify({ pane: '验收', started_at: '1800000000000' })],
  ['future timestamp', JSON.stringify({ pane: '验收', started_at: 1800000000001 })],
] as const) {
  test(`${name} mark permits normal return`, async t => {
    const o = await awayOffice(t, { restore: { state: 'idle', source: 'idle', since: 1800000000000, until: null } });
    if (content !== undefined) writeFileSync(path.join(o.home, '自动验收中'), content);
    await o.idle(130000); await o.idle(1000);
    assert.equal(o.status().state, 'here');
    if (content !== undefined) assert.equal(o.logs.filter(line => line.includes('automation mark')).length, 1);
  });
}
test('valid mark leaves idle fallback and explicit office return working; override path is used', async t => {
  const o = await awayOffice(t, { automationMark: 'custom-mark' });
  const boss = await o.connect();
  writeFileSync(path.join(o.home, 'custom-mark'), JSON.stringify({ pane: '验收', started_at: o.now() }));
  await o.idle(16 * 60000); assert.equal(o.status().state, 'idle');
  await o.idle(1000); assert.equal(o.status().state, 'idle');
  await boss.send({ t: 'away.back' }); assert.equal(o.status().state, 'here');
});

test('a mark expiring during input permits return without another two-minute wait', async t => {
  const o = await awayOffice(t, { restore: { state: 'idle', source: 'idle', since: 1800000000000, until: null } });
  writeFileSync(path.join(o.home, '自动验收中'), JSON.stringify({ pane: '验收', started_at: o.now() }));
  await o.idle(130000);
  o.advance(2 * HOUR);
  await o.idle(1000); assert.equal(o.status().state, 'idle');
  o.advance(1);
  await o.idle(1000); assert.equal(o.status().state, 'here');
  assert.equal(o.logs.filter(line => line.includes('automation mark expired')).length, 1);
});

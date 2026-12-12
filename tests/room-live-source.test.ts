import test from 'node:test';
import assert from 'node:assert/strict';
import { LiveSource } from '../src/server/room/live-source.js';
test('same worker keeps floor-specific desks and frames without cross-floor delivery', () => {
  const viewers: unknown[] = [];
  const source = new LiveSource({ toFloor() {}, toAll() {}, changed() {}, toViewers: (...args) => viewers.push(args) });
  const work = (floorId: string, deskId: string) => ({
    floorId,
    workers: [
      {
        id: 'shared-worker',
        deskId,
        name: 'Agent',
        status: 'working',
        color: '#123456',
        provider: 'codex',
        nameSource: 'pane',
        headLabel: { name: 'Label', task: 'Task' },
      },
    ],
    screens: { 'shared-worker': { snapshot: floorId, cols: 80, rows: 24 } },
  });
  source.acceptWork(1, [work('lobby', 'desk-lobby'), work('project', 'desk-project')], new Set(['lobby', 'project']));
  assert.equal(source.workers('lobby')[0].deskId, 'desk-lobby');
  assert.equal(source.workers('project')[0].deskId, 'desk-project');
  assert.equal(source.frame('shared-worker', 'en', 0, 'lobby')?.data, 'lobby');
  assert.equal(source.frame('shared-worker', 'en', 0, 'project')?.data, 'project');
  assert.equal(source.workers('project')[0].provider, 'codex');
  assert.equal(source.workers('project')[0].nameSource, 'pane');
  source.acceptWork(2, [work('project', 'desk-project')], new Set(['lobby', 'project']));
  assert.equal(source.frame('shared-worker', 'en', 0, 'lobby'), undefined);
  assert.equal(source.frame('shared-worker', 'en', 0, 'project')?.data, 'project');
  assert.ok(viewers.every((v: any) => ['lobby', 'project'].includes(v[3])));
  source.stop();
});

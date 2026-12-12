import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeGong } from '../src/server/herdr/merge-gong.js';
import type { ServerMsg } from '../src/shared/protocol.js';
import { setLanguage, tr } from '../src/client/i18n/index.js';
import { arrivedText } from '../src/client/nextup.js';
import type { WorkerInfo } from '../src/shared/protocol.js';
import { CASTLE } from '../src/shared/maps/castle.js';

// The core path the launch video walks (审查 1): a merge in a herdr office rings the gong, N says where it took
// you in the page's language, and the dungeon escort talks Chinese.

const merge = (number: number, workerId?: string, repo = 'me/demo-project'): ServerMsg => ({ t: 'merge.celebrate', repo, number, title: '安装说明补全', branch: 'fix/x', url: '', mergedAt: 0, ...(workerId ? { workerId } : {}) });

test('a merge rings the gong once, on the merging employee’s floor, or on the floor of the repository with nobody recognised', () => {
  const sent: { floorId: string; msg: ServerMsg }[] = [];
  const hear = mergeGong(
    { workerFloor: (id) => (id === 'w1' ? 'floor-a' : undefined), projects: () => [{ id: 'floor-a', name: 'A', repo: 'other' }, { id: 'floor-b', name: 'B', repo: 'demo-project' }] },
    (floorId, msg) => sent.push({ floorId, msg }),
  );
  hear(merge(12, 'w1'));
  hear(merge(12, 'w1'));
  hear(merge(13));
  hear({ t: 'tests.state', workerId: 'w1', state: 'failed', summary: '' });
  assert.deepEqual(sent, [
    { floorId: 'floor-a', msg: { t: 'gong', why: 'merged', pr: 12 } },
    { floorId: 'floor-b', msg: { t: 'gong', why: 'merged', pr: 13 } },
  ]);
});

const waiting = (extra: Partial<WorkerInfo>) => ({ id: 'w', kind: 'agent', deskId: 'd', name: 'vid-oct05-dev', color: '#fff', status: 'needs_input', acked: false, createdBy: 'herdr', createdAt: 0, cols: 80, rows: 24, viewers: [], viewerIds: [], ...extra }) as WorkerInfo & { status: 'needs_input' };

test('N says who it took you to by the name over their head, all in Chinese, and nothing on how to open the terminal', () => {
  try {
    setLanguage('zh-CN');
    const w = waiting({ headLabel: { name: '安装说明补全', task: '' } });
    assert.equal(arrivedText(w, 1, 3), '安装说明补全 需要你（1/3）');
    assert.equal(arrivedText(w, 1, 1), '安装说明补全 需要你');
    setLanguage('en');
    assert.equal(arrivedText(w, 2, 3), '安装说明补全 needs you (2 of 3)');
  } finally {
    setLanguage('zh-CN');
  }
});

test('every line the Kingsguard and the prisoner say on the way to the dungeon has Chinese', () => {
  try {
    setLanguage('zh-CN');
    const lines = CASTLE.sendHome!.steps.flatMap((s) => ('text' in s && Array.isArray(s.text) ? s.text : []));
    assert.ok(lines.length >= 14);
    for (const line of lines) if (line !== '😶 …') assert.notEqual(tr(line), line, line);
  } finally {
    setLanguage('zh-CN');
  }
});

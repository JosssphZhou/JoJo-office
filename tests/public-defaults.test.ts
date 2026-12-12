import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setLanguage, tr } from '../src/client/i18n/index.js';

const source = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

test('the slot machine says Dispatcher in English and 派活机 in Chinese, and nothing in the page says JEV', () => {
  try {
    setLanguage('en');
    assert.equal(tr('Dispatcher'), 'Dispatcher');
    setLanguage('zh-CN');
    assert.equal(tr('Dispatcher'), '派活机');
  } finally {
    setLanguage('zh-CN');
  }
  for (const rel of ['src/client/i18n/locales/en.json', 'src/client/i18n/locales/zh-CN.json', 'src/client/features/slot/index.ts', 'src/client/features/slot/reels.ts']) assert.doesNotMatch(source(rel), /JEV/, rel);
});

test('the recognized main pane is translated and ordinary pane labels retain their names', async () => {
  const { displayWorker, isMainPane } = await import('../src/client/shared/main-pane.js');
  const { MAIN_PANE_NAME } = await import('../src/shared/protocol/herdr.js');
  const worker = { id: 'h-x', name: MAIN_PANE_NAME, status: 'idle' };
  try {
    setLanguage('en');
    assert.equal(displayWorker(worker).name, 'Main chat');
    assert.deepEqual({ ...displayWorker(worker), name: '' }, { ...worker, name: '' });
    assert.equal(isMainPane({ name: 'Main chat' }) && isMainPane({ name: MAIN_PANE_NAME, mainPane: true }), true);
    assert.equal(displayWorker({ ...worker, name: 'alice' }).name, 'alice');
    assert.equal(isMainPane({ name: 'alice', mainPane: false }), false);
    assert.equal(isMainPane({ name: MAIN_PANE_NAME, mainPane: false }), false, 'a label cannot confer main-pane identity');
    assert.equal(displayWorker({ name: MAIN_PANE_NAME, mainPane: false }).name, MAIN_PANE_NAME, 'ordinary pane labels are not translated');
    setLanguage('zh-CN');
    assert.equal(displayWorker(worker).name, '主对话');
  } finally {
    setLanguage('zh-CN');
  }
});

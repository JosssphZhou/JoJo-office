import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { paneSize, ptySize } from '../src/server/live-terminal/size.js';
import { observe } from '../src/server/live-terminal/observe.js';

const layout = JSON.stringify({ result: { layout: { panes: [{ pane_id: 'w1:p2', rect: { width: 90, height: 30 } }, { pane_id: 'w1:p1', rect: { width: 170, height: 49 } }] } } });

test('the pane size comes from its own rectangle in the tab layout', () => {
  assert.deepEqual(paneSize(layout, 'w1:p1'), { cols: 170, rows: 49 });
  assert.equal(paneSize(layout, 'w9:p9'), undefined);
  assert.equal(paneSize('not json', 'w1:p1'), undefined);
});

test('the exact size is read off the pane\'s own terminal: the layout rectangle has herdr\'s scrollbar column in it', async () => {
  const calls: string[][] = [];
  const herdr = async (args: string[]) => { calls.push(['herdr', ...args]); return JSON.stringify({ result: { process_info: { pane_id: 'w1:p1', shell_pid: 82844 } } }); };
  const exec = async (file: string, args: string[]) => { calls.push([file, ...args]); return file === 'ps' ? 'ttys080 \n' : '49 149\n'; };
  assert.deepEqual(await ptySize('w1:p1', herdr, exec), { cols: 149, rows: 49 });
  assert.deepEqual(calls, [['herdr', 'pane', 'process-info', '--pane', 'w1:p1'], ['ps', '-o', 'tty=', '-p', '82844'], ['stty', process.platform === 'darwin' ? '-f' : '-F', '/dev/ttys080', 'size']]);
  assert.equal(await ptySize('w1:p1', herdr, async (file) => file === 'ps' ? '??\n' : '49 149'), undefined, 'no terminal, no size');
  assert.equal(await ptySize('w1:p1', async () => '', exec), undefined, 'herdr did not answer');
  assert.equal(await ptySize('w1:p1', async () => { throw new Error('gone'); }), undefined);
});

test('observing asks herdr for the pane at its own size, so a tall pane keeps its bottom rows', async t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'office-observe-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const log = path.join(dir, 'args.log');
  const bin = path.join(dir, 'herdr');
  writeFileSync(bin, `#!/bin/sh
echo "$@" >> '${log}'
if [ "$1" = pane ]; then echo '${layout}'; exit 0; fi
echo '{"type":"terminal.frame","encoding":"ansi","full":true,"width":170,"height":49,"bytes":"aGk="}'
sleep 5
`);
  chmodSync(bin, 0o755);
  const before = process.env.HERDR_BIN_PATH;
  process.env.HERDR_BIN_PATH = bin;
  t.after(() => { if (before === undefined) delete process.env.HERDR_BIN_PATH; else process.env.HERDR_BIN_PATH = before; });
  let stop = () => {};
  const frame = await new Promise<{ cols: number; rows: number }>(resolve => { stop = observe('w1:p1', resolve, () => {}); });
  stop();
  assert.deepEqual({ cols: frame.cols, rows: frame.rows }, { cols: 170, rows: 49 });
  assert.match(readFileSync(log, 'utf8'), /terminal session observe w1:p1 --cols 170 --rows 49/);
});

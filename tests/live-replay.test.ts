import test from 'node:test';
import assert from 'node:assert/strict';
import { stripMouse } from '../src/client/features/live-terminal/replay.js';

test('a mouse request from the pane is dropped, so xterm never answers it with mouse reports of its own', () => {
  assert.equal(stripMouse('a\x1b[?1000h\x1b[?1006hb\x1b[?1004hc'), 'abc');
  assert.equal(stripMouse('\x1b[?25l\x1b[?1049h\x1b[?2004h'), '\x1b[?25l\x1b[?1049h\x1b[?2004h', 'cursor, alternate screen and paste modes stay');
});

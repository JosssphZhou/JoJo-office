import test from 'node:test';
import assert from 'node:assert/strict';
import { clock, isLinearUrl, wrapLines } from '../src/client/features/linear/layout.js';

// One unit per character, so a width is a character count.
const m = (t: string) => [...t].length;

test('a short title stays on one line', () => {
  assert.deepEqual(wrapLines(m, '排查录音漏字', 10, 2), ['排查录音漏字']);
});

test('a long title breaks between characters and the last line ends in …', () => {
  assert.deepEqual(wrapLines(m, '流水线通过判定认出带说明的写法不放行有验收缺口的', 10, 2), ['流水线通过判定认出带', '说明的写法不放行有…']);
  for (const line of wrapLines(m, '一二三四五六七八九十一二三四五六七八九十一二三四五', 10, 2)) assert.ok(m(line) <= 10);
});

test('a title that fits in the lines it has is not cut', () => {
  assert.deepEqual(wrapLines(m, '一二三四五六七八九十一二三', 10, 2), ['一二三四五六七八九十', '一二三']);
  assert.deepEqual(wrapLines(m, '一二三四五六七八九十一二三四五六七八九十', 10, 2), ['一二三四五六七八九十', '一二三四五六七八九十']);
});

test('an empty title gives no lines', () => {
  assert.deepEqual(wrapLines(m, 'Hello', 10, 2), ['Hello']);
  assert.deepEqual(wrapLines(m, '   ', 10, 2), []);
});

test('only pages on linear.app may be opened from the board', () => {
  assert.ok(isLinearUrl('https://linear.app/example/project/0123456789ab'));
  assert.ok(!isLinearUrl('http://linear.app/x'));
  assert.ok(!isLinearUrl('https://linear.app.evil.example/x'));
  assert.ok(!isLinearUrl('javascript:alert(1)'));
  assert.ok(!isLinearUrl(''));
});

test('the update time is two-digit hours and minutes', () => {
  assert.equal(clock(new Date(2026, 9, 3, 7, 5).getTime()), '07:05');
});

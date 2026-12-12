import test from 'node:test';
import assert from 'node:assert/strict';
import { BANNER_CHARS, MergeQueue, bannerText, burstSparks, smokeAlpha, smokeSize, sparkLight } from '../src/client/features/fireworks/logic.js';
import { setLanguage } from '../src/client/i18n/index.js';

test('the banner says「已合并 #编号」and the title, the title cut short and the number never', () => {
  assert.equal(bannerText(4, '购物车满减优惠'), '已合并 #4 购物车满减优惠');
  const long = bannerText(101, '一'.repeat(60));
  assert.equal([...long].length, '已合并 #101 '.length + BANNER_CHARS);
  assert.ok(long.startsWith('已合并 #101 '));
  assert.ok(long.endsWith('…'));
  setLanguage('en');
  try {
    assert.equal(bannerText(4, '购物车满减优惠'), 'Merged #4 购物车满减优惠');
  } finally {
    setLanguage('zh-CN');
  }
});

test('merges wait their turn, and a rush keeps only the newest', () => {
  const q = new MergeQueue<number>(3);
  assert.deepEqual(q.push(1), []);
  q.push(2);
  q.push(3);
  assert.deepEqual(q.push(4), [1]);
  assert.equal(q.next(), 2);
  assert.equal(q.length, 2);
});

test('a burst throws its sparks out evenly in every direction', () => {
  const sparks = burstSparks(64, 3, 4, () => 0.5);
  assert.equal(sparks.length, 64);
  const up = sparks.filter((s) => s.vy > 0).length;
  assert.ok(up >= 30 && up <= 34, `about half go up, got ${up}`);
  assert.deepEqual([...new Set(sparks.map((s) => s.hue))].sort(), [0, 1, 2, 3]);
  for (const s of sparks) assert.ok(Math.hypot(s.vx, s.vy, s.vz) <= 3 * 1.15 + 1e-9);
});

test('a spark is bright at first and out when its time is up', () => {
  assert.equal(sparkLight(0, 1.5), 1);
  assert.ok(sparkLight(1.0, 1.5) < sparkLight(0.5, 1.5));
  assert.equal(sparkLight(1.5, 1.5), 0);
});

test('smoke swells and thins out', () => {
  assert.equal(smokeSize(0, 2, 0.1, 0.5), 0.1);
  assert.ok(Math.abs(smokeSize(2, 2, 0.1, 0.5) - 0.5) < 1e-9);
  assert.ok(smokeAlpha(0.05, 2, 0.9) < smokeAlpha(0.3, 2, 0.9));
  assert.ok(smokeAlpha(1.5, 2, 0.9) < smokeAlpha(0.3, 2, 0.9));
  assert.equal(smokeAlpha(2, 2, 0.9), 0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { renderPolicy } from '../src/client/render-policy.js';

test('low and medium graphics work outside terminal mode without changing frame pacing', () => {
  const high = renderPolicy(false, 'high');
  const medium = renderPolicy(false, 'medium');
  const low = renderPolicy(false, 'low');
  assert.equal(low.outlines, false);
  assert.equal(low.shadowSize, 0);
  assert.equal(low.pixelRatio, 1);
  assert.equal(medium.outlines, false);
  assert.equal(medium.shadowSize, 1024);
  assert.equal(medium.pixelRatio, 1.5);
  assert.equal(high.outlines, true);
  assert.equal(high.shadowSize, 2048);
  for (const p of [low, medium]) {
    assert.equal(p.activeFps, high.activeFps);
    assert.equal(p.blurFps, high.blurFps);
    assert.equal(p.blurBatteryFps, high.blurBatteryFps);
  }
});

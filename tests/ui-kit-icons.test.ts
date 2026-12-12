// The icon kit (src/client/ui/kit/icons.ts): every icon is drawn the same way, on the same grid.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ICONS, iconSvg } from '../src/client/ui/kit/icons.js';

test('every icon in the kit draws on the 24 grid with the round stroke', () => {
  assert.equal(new Set(ICONS.map((i) => i.name)).size, ICONS.length);
  for (const { name } of ICONS) {
    const svg = iconSvg(name);
    assert.match(svg, /viewBox="0 0 24 24"/, name);
    assert.match(svg, /stroke-linecap="round"/, name);
    assert.match(svg, /<(path|circle|rect|line|polyline|ellipse|polygon)\b/, name);
  }
  assert.match(iconSvg('bell'), /stroke-width="2.7"/);
});

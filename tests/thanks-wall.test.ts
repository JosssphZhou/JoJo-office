import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AISLES, FREESTANDING, STOPS, type FloorBox } from '../src/shared/flow.js';
import { BOARDS, FLOOR, JUKEBOX, TV, WALL_HEIGHT } from '../src/shared/layout.js';
import { THANKS_FLOOR, THANKS_WALL, thanksWallSpan } from '../src/shared/thanks.js';

import { THANKS } from '../src/client/features/thanks/list.js';

// The thanks wall in the lobby (docs/office-flow.md, README's 致谢 and Acknowledgements): where it hangs, who is on
// it, and what is kept off it.

const source = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const inside = (x: number, z: number, b: FloorBox) => x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ;

/** The projects the wall has to thank, as their names are written on it. */

/** What stays out of the public office, and so off the wall and its README sections: personal extras and game trademarks. */
const KEPT_OFF = /小丑牌|Balatro|哆啦|Doraemon|League|\bLoL\b|Riot|英雄联盟/i;

test('the thanks wall hangs in the lobby on the lounge wall, clear of the services board, the TV and the north wall', () => {
  assert.equal(THANKS_FLOOR, 'herdr-all');
  assert.equal(THANKS_WALL.x, FLOOR.maxX, 'it hangs on the east wall');
  const span = thanksWallSpan();
  // Each neighbour's frame takes 0.15 m past its picture (the stretch room.ts marks as taken).
  const services = BOARDS.services.z + (BOARDS.services.width + 0.3) / 2;
  const tv = TV.z - (TV.width + 0.3) / 2;
  assert.ok(span.u0 >= services + 0.1, `it runs into the services board: ${span.u0.toFixed(2)} against ${services.toFixed(2)}`);
  assert.ok(span.u1 <= tv - 0.1, `it runs into the TV: ${span.u1.toFixed(2)} against ${tv.toFixed(2)}`);
  assert.ok(span.y0 > 0.5 && span.y1 < WALL_HEIGHT, 'it hangs off the floor');
  assert.ok(Math.abs(JUKEBOX.z - THANKS_WALL.z) > 5, 'it is not over the jukebox');
});

test('the press-E spot of the thanks wall is on the walking plan, off every aisle and clear of what stands on the floor', () => {
  const stop = STOPS.find((s) => s.name === 'thanks wall');
  assert.ok(stop, 'the thanks wall has no press-E spot in STOPS');
  const [x, z] = stop.at;
  assert.ok(Math.abs(z - THANKS_WALL.z) < 0.01 && x < THANKS_WALL.x - 0.8, 'the spot is not in front of the wall');
  for (const a of AISLES) assert.ok(!inside(x, z, a.box), `the spot stands in the ${a.name}`);
  for (const f of FREESTANDING) {
    assert.ok(!inside(x, z, f.box), `the spot is inside the ${f.name}`);
    assert.ok(!(f.box.maxX > x && f.box.minZ < z && f.box.maxZ > z), `the ${f.name} stands between the spot and the wall`);
  }
});

/** The rows of the table under a README heading. */
function tableUnder(heading: string): string[] {
  const readme = source('README.md');
  const at = readme.indexOf(`\n## ${heading}\n`);
  assert.ok(at >= 0, `README has no "${heading}" section`);
  const rest = readme.slice(at + heading.length + 5);
  const end = rest.search(/\n## /);
  const section = end < 0 ? rest : rest.slice(0, end);
  return section.split('\n').filter((l) => l.startsWith('| ['));
}

test('README thanks the same projects in Chinese and English, each with its license, and keeps the upstream notice', () => {
  for (const heading of ['致谢', 'Acknowledgements']) {
    const rows = tableUnder(heading);
    assert.equal(rows.length, THANKS.length, `${heading} lists ${rows.length} projects, the wall ${THANKS.length}`);
    for (const t of THANKS) {
      const row = rows.find((r) => r.startsWith(`| [${t.name}](`));
      assert.ok(row, `${heading} has no row for ${t.name}`);
      assert.ok(row.includes(t.license.replace('-1.0', ' 1.0').replace('OFL-1.1', 'OFL 1.1')), `${heading} gives ${t.name} no license`);
      assert.doesNotMatch(row, KEPT_OFF, row);
    }
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { CARD, arrange, openCards, overlaps, type Box, type Tag } from '../src/client/features/label-layout/layout.js';

const viewport: Box = { left: 8, top: 8, width: 1424, height: 884 };
const box = (left: number, top: number, width = 140, height = 36): Box => ({ left, top, width, height });
const tag = (id: string, away: number, o: Partial<Tag> = {}): Tag => ({ id, away, depth: away + 6, pinned: undefined, asking: false, ...o });

test('far away, nobody opens a task card on its own', () => {
  assert.deepEqual([...openCards([tag('near', 1)], new Set())], ['near']);
  const tags = [tag('a', 20), tag('b', 14), tag('c', CARD.near + 1)];
  assert.deepEqual([...openCards(tags, new Set())], []);
});

test('only the few nearest open for being near, and a pinned one always opens', () => {
  const tags = [tag('a', 1), tag('b', 2), tag('c', 3), tag('d', 3.5), tag('far', 30, { pinned: 'hovered' })];
  assert.deepEqual([...openCards(tags, new Set())].sort(), ['a', 'b', 'c', 'far']);
});

test('a card that is open stays open a little past where it opened', () => {
  const tags = [tag('a', (CARD.near + CARD.leave) / 2)];
  assert.equal(openCards(tags, new Set()).size, 0);
  assert.equal(openCards(tags, new Set(['a'])).size, 1);
});

test('a crowd of names in one place never lie on top of each other', () => {
  const tags = Array.from({ length: 12 }, (_, i) => tag(`w${i}`, 15 + i, { name: box(600 + (i % 3) * 10, 400 + i, 140, 36) }));
  const shown = [...arrange(tags, new Set(), [], viewport).values()].flatMap(p => (p.name ? [p.name] : []));
  assert.ok(shown.length >= 3, 'some names still show');
  for (const [i, a] of shown.entries()) for (const b of shown.slice(i + 1)) assert.ok(!overlaps(a, b, 0), 'two names overlap');
});

test('the selected worker is placed first, and its card shows over a name that was there first', () => {
  const tags = [
    tag('near', 3, { name: box(500, 300), card: box(480, 200, 240, 120) }),
    tag('picked', 40, { pinned: 'selected', name: box(500, 330), card: box(450, 220, 300, 140) }),
  ];
  const placed = arrange(tags, openCards(tags, new Set()), [], viewport);
  assert.equal(placed.get('picked')!.card, true);
  // The nearer card would cover the selected one, so it gives way and shows its name instead.
  assert.equal(placed.get('near')!.card, false);
  const name = placed.get('near')!.name;
  assert.ok(!name || !overlaps(name, tags[1].card!, 0), 'the name stays off the selected card');
});

test('a worker asking for you keeps its name ahead of one that is not', () => {
  const tags = [tag('idle', 10, { name: box(500, 300) }), tag('asks', 25, { asking: true, name: box(500, 300) })];
  const placed = arrange(tags, new Set(), [], viewport);
  assert.deepEqual(placed.get('asks')!.name, box(500, 300));
  assert.notDeepEqual(placed.get('idle')!.name, box(500, 300));
});

test('names keep off a red pin, and a name with nowhere to go is left out', () => {
  assert.deepEqual(arrange([tag('visible', 10, { name: box(500, 300) })], new Set(), [], viewport).get('visible')!.name, { left: 500, top: 300, width: 140, height: 36 });
  const pin = box(400, 200, 400, 400);
  const tags = [tag('a', 10, { name: box(500, 300) })];
  const name = arrange(tags, new Set(), [pin], viewport).get('a')!.name;
  assert.ok(!name || !overlaps(name, pin, 0));
  const tight: Box = { left: 0, top: 0, width: 100, height: 20 };
  assert.equal(arrange(tags, new Set(), [], tight).get('a')!.name, undefined);
});

test('the tag over a head is a short name: six Chinese characters at most, Latin letters counting about half', async () => {
  const { shortTitle } = await import('../src/client/features/staffcard/logic.js');
  assert.equal(shortTitle('检查接口返回并补充异常处理'), '检查接口返…');
  assert.equal(shortTitle('调整办公室灯光'), '调整办公室…');
  assert.equal(shortTitle('调整办公室'), '调整办公室');
  assert.equal(shortTitle('Claude Code'), 'Claude Co…');
});

test('cards at the screen edge stay inside and move away from the floor plaque and waiting banner', () => {
  const view = box(8, 8, 1084, 784);
  const hud = [box(12, 12, 210, 60), box(280, 72, 540, 65)];
  const tags = [tag('manager', 1, {card:box(-180, 30, 240, 120)}),tag('waiting', 2, {pinned:'hovered',card:box(430,70,240,100)})];
  const placed = arrange(tags, new Set(tags.map(t => t.id)), hud, view);
  for (const t of tags) {
    const p = placed.get(t.id)!;
    assert.equal(p.card,true);
    const r=p.cardBox!;
    assert.ok(r.left>=view.left && r.top>=view.top && r.left+r.width<=view.left+view.width && r.top+r.height<=view.top+view.height);
    assert.ok(hud.every(h=>!overlaps(r,h,0)));
  }
});

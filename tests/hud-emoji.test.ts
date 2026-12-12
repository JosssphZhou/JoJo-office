import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EMOJI_ICON, UNDRAWN, emojiIcon, hasEmoji, leadingIcon, stripEmoji } from '../src/client/ui/kit/emoji.js';
import { ICONS } from '../src/client/ui/kit/icons.js';

// The HUD over the 3D office shows no emoji (docs/界面设计.md): text that still carries one is drawn with the kit's icon
// in its place (ui/kit/emoji.ts). These tests keep that table honest; tests/browser/hud-emoji.mjs checks the rendered page.

const EMOJI = /(?![©®™])(?:\p{Extended_Pictographic}|[✓✕→↗⎇♪☰])[︎️]?[\u{1F3FB}-\u{1F3FF}]?/gu;
const bare = (e: string) => e.replace(/[︎️]/g, '');

test('every emoji the table maps to is an icon the kit draws', () => {
  const names = new Set<string>(ICONS.map((i) => i.name));
  for (const [emoji, name] of Object.entries(EMOJI_ICON)) assert.ok(names.has(name), `${emoji} -> ${name} is not in the icon set`);
});

test('every emoji in a hint, a toast or the floor label has an icon or is on the list of ones left undrawn', () => {
  // Those texts reach the page through the dictionary; other windows and the 3D scene's own faces are not this test's.
  const found = new Map<string, string>();
  const walk = (dir: string) => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (p.endsWith('.ts') && !p.includes('/kit/')) {
        for (const line of readFileSync(p, 'utf8').split('\n')) {
          if (!/hintTitle\(|aside\(|\bkey\(|toast\(|setProjectName|project-(name|meta)|title\(tr\(/.test(line)) continue;
          for (const m of line.matchAll(EMOJI)) found.set(bare(m[0]), p);
        }
      }
    }
  };
  walk(fileURLToPath(new URL('../src/client', import.meta.url)));
  const undecided = [...found].filter(([e]) => !(e in EMOJI_ICON) && !UNDRAWN.includes(e));
  assert.deepEqual(undecided, [], 'give each an icon in EMOJI_ICON (ui/kit/emoji.ts) or add it to UNDRAWN: ' + undecided.map(([e, p]) => `${e} (${p})`).join(', '));
});

test('finding emoji gives the same answer every time it is asked', () => {
  // A shared global pattern keeps its position between calls; asking twice must not skip the emoji the second time.
  for (let i = 0; i < 3; i++) assert.equal(hasEmoji('🏢 Agent Office'), true);
  assert.equal(hasEmoji('Agent Office'), false);
  assert.equal(hasEmoji('© 2026 ™'), false);
});

test('an emoji turns into its icon, and the variation selector does not change which', () => {
  assert.equal(emojiIcon('🙋'), 'hand');
  assert.equal(emojiIcon('⚠️'), 'triangle-alert');
  assert.equal(emojiIcon('⚠'), 'triangle-alert');
  assert.equal(emojiIcon('🚬'), undefined);
  assert.equal(leadingIcon('🛗 Elevator'), 'arrow-up-down');
  assert.equal(leadingIcon('Elevator 🛗'), undefined);
  assert.equal(leadingIcon('🚬 Ashtray'), undefined);
});

test('text for what cannot hold an icon loses its emoji and the space after each', () => {
  assert.equal(stripEmoji('✅ Agent is done'), 'Agent is done');
  assert.equal(stripEmoji('🙋 小林 needs you'), '小林 needs you');
  assert.equal(stripEmoji('🔔 Notifications ⚠️ are on'), 'Notifications are on');
  assert.equal(stripEmoji('No emoji here'), 'No emoji here');
});

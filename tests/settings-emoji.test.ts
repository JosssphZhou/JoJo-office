// The Settings window has no emoji in its words: an icon or plain text stands in (docs/界面设计.md). This reads the
// source of every Settings module, so a label that gains an emoji again fails here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { tr } from '../src/client/i18n/index.js';
import english from '../src/client/i18n/locales/en.json' with { type: 'json' };

const root = path.join(import.meta.dirname, '..');
const ui = path.join(root, 'src/client/ui');
const files = [...readdirSync(ui).filter((f) => /^settings.*\.ts$/.test(f)).map((f) => path.join(ui, f)), path.join(root, 'src/client/features/quality/index.ts')];

const PICTOGRAPH = /\p{Extended_Pictographic}/u;
const LITERAL = /\btrf?\(\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1/g;

/** Existing dictionary sentences that still name an emoji of another window's button or of the name tag. Their wording is the
 *  copy cleanup's to change, not the interface restyle's; delete an entry here when that cleanup removes its emoji. */
const PENDING_COPY = new Set([
  '⚙️ in settings',
]);

const strip = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');

test('Settings modules write no emoji, in code or in the sentences they look up', () => {
  const seen: string[] = [];
  for (const file of files) {
    const code = strip(readFileSync(file, 'utf8'));
    const literals = [...code.matchAll(LITERAL)].map((m) => m[2]);
    for (const key of literals) {
      seen.push(key);
      if (PENDING_COPY.has(key)) continue;
      assert.ok(!PICTOGRAPH.test(key), `${path.basename(file)}: tr("${key}") has an emoji`);
      assert.ok(!PICTOGRAPH.test(tr(key)), `${path.basename(file)}: the Chinese for "${key}" has an emoji`);
      assert.ok(!PICTOGRAPH.test((english.messages as Record<string, string>)[key] ?? key), `${path.basename(file)}: the English for "${key}" has an emoji`);
    }
    const rest = code.replace(LITERAL, '');
    assert.ok(!PICTOGRAPH.test(rest), `${path.basename(file)} has an emoji outside tr()`);
  }
  assert.ok(seen.length > 60, 'the scan found the Settings sentences');
  for (const key of PENDING_COPY) assert.ok(seen.includes(key), `PENDING_COPY has a sentence Settings no longer uses: ${key}`);
});

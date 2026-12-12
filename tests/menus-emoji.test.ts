// The menus and panels have no emoji in their words: an icon or plain text stands in (docs/界面设计.md). This reads the source of the
// ☰ menu and its actions, the members and colleagues lists, the elevator, the floor list, the controls help, the character select
// and the emote wheel, so a label that gains an emoji again fails here. tests/browser/menus-window.mjs does the same on the drawn page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { tr } from '../src/client/i18n/index.js';
import english from '../src/client/i18n/locales/en.json' with { type: 'json' };

const root = path.join(import.meta.dirname, '..');
const client = path.join(root, 'src/client');
const files = ['ui/menu.ts', 'ui/people.ts', 'ui/workers-panel.ts', 'ui/elevator.ts', 'ui/floormenu.ts', 'ui/help.ts', 'ui/hud.ts', 'ui/character.ts', 'features/emotes/ui.ts', 'features/hud/index.ts'].map((f) => path.join(client, f));

const PICTOGRAPH = /\p{Extended_Pictographic}/u;
const LITERAL = /\btrf?\(\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1/g;

/** Existing dictionary sentences that still name an emoji, or that stay as they are: what the name tag says is the scene text
 *  task's, the sentences that name another window's button are the copy cleanup's. Delete an entry when that work removes its emoji. */
const PENDING_COPY = new Set([
  '🛗 at the elevator',
  '🪞 picking a new look',
  'Put back the issue card in your hands (E at a note on the issues board, or ✋ Pick it up in an issue; then E at an empty desk, a worker or the queue board), or drop the basketball',
  'Walk up to the office dog and press E to pet it. When a worker needs input, it runs to that desk and barks. Name it in ⚙️ Settings',
  'Dictate: in a worker’s terminal or a prompt box, hold Ctrl+Space (or the 🎤) and talk, and what you said is typed in when you let go, for you to read over and send. A quick tap leaves it listening until you tap again. The browser does the listening (Chrome, Edge and Safari can), so there’s nothing to install',
]);

const strip = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');

test('the menus and panels write no emoji, in code or in the sentences they look up', () => {
  const seen: string[] = [];
  const problems: string[] = [];
  const check = (ok: boolean, message: string) => ok || problems.push(message);
  for (const file of files) {
    const code = strip(readFileSync(file, 'utf8'));
    const literals = [...code.matchAll(LITERAL)].map((m) => m[2]);
    for (const key of literals) {
      seen.push(key);
      if (PENDING_COPY.has(key)) continue;
      check(!PICTOGRAPH.test(key), `${path.basename(file)}: tr("${key}") has an emoji`);
      check(!PICTOGRAPH.test(tr(key)), `${path.basename(file)}: the Chinese for "${key}" has an emoji`);
      check(!PICTOGRAPH.test((english.messages as Record<string, string>)[key] ?? key), `${path.basename(file)}: the English for "${key}" has an emoji`);
    }
    // The rest of the code. The help's rows hold sentences in tr() and the one that has "Q" keeps its keys as text.
    const rest = code.replace(LITERAL, '');
    check(!PICTOGRAPH.test(rest), `${path.basename(file)} has an emoji outside tr()`);
  }
  assert.deepEqual(problems, []);
  assert.ok(seen.length > 80, 'the scan found the sentences');
  for (const key of PENDING_COPY) assert.ok(seen.includes(key), `PENDING_COPY has a sentence the menus no longer use: ${key}`);
});

// The text and signs in the 3D scene (src/client/world/scene-text.ts, scene-label.ts): they wear the interface kit's
// colors and font, and draw its icons where they used to draw emoji. Only the page's own text is checked here; the
// emoji in speech, chat and jail mutterings are somebody's words and stay as typed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ICONS } from '../src/client/ui/kit/icons.js';
import { SCENE, SCENE_FONT, knownTone, plainText, runsOf } from '../src/client/world/scene-text.js';

const root = path.join(import.meta.dirname, '..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');

/** The game palette's values (styles/palette.css), by their names without `--game-`. */
function paletteVars(): Map<string, string> {
  const css = read('src/client/styles/palette.css');
  return new Map([...css.matchAll(/--game-([a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
}

/** theme.css's `--ui-*` values, with a `var(--game-…)` read from the palette. */
function themeVars(): Map<string, string> {
  const css = read('src/client/ui/kit/theme.css');
  const root = css.slice(css.indexOf(':root {'), css.indexOf('}', css.indexOf(':root {')));
  const game = paletteVars();
  return new Map([...root.matchAll(/--ui-([a-z-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim().replace(/^var\(--game-([a-z0-9-]+)\)$/, (_, n) => game.get(n) ?? _)]));
}

test('the scene labels use the same colors as theme.css and the font of type.css', () => {
  const css = themeVars();
  const same: Record<string, keyof typeof SCENE> = {
    surface: 'surface', sunken: 'sunken', raise: 'raise', ink: 'ink', muted: 'muted', faint: 'faint', edge: 'edge', primary: 'primary',
    'primary-text': 'primaryText', success: 'success', 'success-bg': 'successBg', warning: 'warning', 'warning-bg': 'warningBg',
    danger: 'danger', 'danger-bg': 'dangerBg', info: 'info', 'info-bg': 'infoBg',
  };
  for (const [variable, key] of Object.entries(same)) assert.equal(SCENE[key], css.get(variable), `--ui-${variable}`);
  assert.equal(SCENE_FONT, /--ui-font:\s*([^;]+);/.exec(read('src/client/ui/kit/type.css'))?.[1].trim());
  const game = paletteVars();
  for (const key of ['cocoa', 'wood', 'leaf', 'sky', 'sun', 'berry', 'grape', 'stone', 'paper'] as const) assert.equal(SCENE[key], game.get(key), `--game-${key}`);
  // The band along the bottom of the hint bar's key cap is written into its rule as it is, not as a variable.
  assert.equal(SCENE.keyBand, /\.hint \.key \{[^}]*inset 0 -3px 0 (#[0-9a-f]{6})/.exec(read('src/client/styles/hud.css'))?.[1], '.hint .key');
});

test('an emoji becomes the kit icon it stands for, with no emoji left in the words', () => {
  const names = new Set<string>(ICONS.map((i) => i.name));
  assert.deepEqual(runsOf('⌨️ working'), [{ icon: 'keyboard' }, { text: 'working' }]);
  assert.deepEqual(runsOf('No open issues 🎉'), [{ text: 'No open issues ' }, { icon: 'party-popper' }]);
  assert.equal(plainText('🙋 NEEDS YOU'), 'NEEDS YOU');
  // A place on the scenic road has no icon: its name is enough.
  assert.equal(plainText('🌾 Meadowbrook Farm'), 'Meadowbrook Farm');
  // Somebody's own words stay as typed, and an emoji nobody mapped stays visible instead of vanishing.
  assert.deepEqual(runsOf('🎉 hi', true), [{ text: '🎉 hi' }]);
  assert.deepEqual(runsOf('😀 hi'), [{ text: '😀 hi' }]);
  for (const run of runsOf('🐱 🐶 🔇 🎙️ 💤 🔀 ✅ ⚠️ 🌿 🚧 🤝 📌')) assert.ok('text' in run || names.has(run.icon), JSON.stringify(run));
  assert.equal(knownTone('#ffec99'), 'warning');
  assert.equal(knownTone('#abcdef'), undefined);
});

/** The files whose text is drawn in the scene and was moved to the kit's look. */
const SCENE_FILES = [
  'src/client/world/scene-label.ts', 'src/client/world/toon.ts', 'src/client/world/desksigns.ts', 'src/client/world/office/wing.ts',
  'src/client/world/character/worker-badges.ts', 'src/client/world/character/person.ts',
  'src/client/features/cat/world.ts', 'src/client/features/dog/world.ts', 'src/client/features/peers/index.ts', 'src/client/features/staffcard/world.ts',
  'src/client/features/whiteboard/world.ts', 'src/client/features/tv/index.ts', 'src/client/features/projector/index.ts', 'src/client/features/jukebox/world.ts',
  'src/client/features/rooftop/world.ts', 'src/client/features/bargames/world.ts', 'src/client/features/slot/world.ts',
  'src/client/features/serverroom/world.ts', 'src/client/features/hanging/world.ts', 'src/client/features/needsyou/world.ts',
  'src/client/features/bookshelf/world.ts', 'src/client/features/gong/world.ts', 'src/client/world/stack.ts',
  'src/client/world/elevator.ts', 'src/client/world/outside.ts', 'src/client/world/scenic/road.ts', 'src/client/world/scenic/coast.ts',
  'src/client/world/scenic/tunnel.ts', 'src/client/world/office/room.ts', 'src/client/world/office/meeting-room.ts', 'src/client/world/office/seats.ts',
  'src/client/world/office/loft.ts', 'src/client/world/office/balcony.ts', 'src/client/world/office/shell.ts', 'src/client/world/castle/props.ts',
  'src/client/world/castle/seats.ts', 'src/client/world/castle/boards.ts',
];

/** Words said by a worker or an animal, or a game's own pieces: they stay as drawn. */
const STAYS = new Set(['🍞', '💧', '🙏', '😩', '🐀', '🥶', '📜', '😢', '🥲', '😞', '🥺', '😶', '🪂', '❤', '💗', '🙂', '🃏', '☠', '💀']);

test('the sentences the scene files draw have an icon for every emoji in them', () => {
  const sentences = new Set<string>();
  for (const file of [...SCENE_FILES, 'src/client/i18n/worker-status.ts']) {
    for (const m of read(file).matchAll(/\btrf?\(\s*(["'`])((?:(?!\1).)*)\1/g)) sentences.add(m[2]);
    if (file.endsWith('worker-status.ts')) for (const m of read(file).matchAll(/: '([^']+)'/g)) sentences.add(m[1]);
  }
  const strays = new Set<string>();
  for (const text of sentences) for (const run of runsOf(text)) if ('text' in run) for (const m of run.text.matchAll(/\p{Extended_Pictographic}/gu)) if (!STAYS.has(m[0])) strays.add(`${m[0]} in "${text}"`);
  assert.deepEqual([...strays], [], 'add an icon for it to EMOJI_ICON in scene-text.ts');
});

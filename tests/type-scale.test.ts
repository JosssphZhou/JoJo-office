// The type scale (src/client/ui/kit/type.css, docs/界面设计.md「字号」): Chinese in the interface takes its size and
// weight from the scale's variables, never from a pixel value of its own, and nothing that can hold Chinese
// goes under 12px. Text drawn into the 3D scene takes its font from world/scene-type.ts.
//
// A literal is allowed on a line that says why with `/* type: … */` (an emoji used as an icon, say).
// The stylesheets that still had literals when the scale came in are listed with how many each had: they
// may only go down, and one that reaches 0 comes off the list. Nothing new goes on it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { NAME_TAG_PX, SCENE_FONT, SCENE_WEIGHT, TASK_CARD, TASK_CARD_PX } from '../src/client/world/scene-type.js';

const root = path.join(import.meta.dirname, '..');
const read = (f: string) => readFileSync(path.join(root, f), 'utf8');

/** The stylesheets under src/client that git knows about. */
function stylesheets(): string[] {
  const out = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '--', 'src/client'], { cwd: root, encoding: 'utf8' });
  return out.split('\n').filter((f) => f.endsWith('.css') && existsSync(path.join(root, f)));
}

/** A size in px, or a weight over Semibold, written straight into a font declaration. */
const LITERAL = /font-size:\s*\d+(?:\.\d+)?px|font:\s*(?:\d00\s+)?\d+(?:\.\d+)?px|font(?:-weight)?:\s*[7-9]00\b/g;

/** Each line's literals, minus the ones on a line that gives its reason. */
function literals(css: string): string[] {
  return css.split('\n').flatMap((line) => (line.includes('/* type:') ? [] : (line.match(LITERAL) ?? [])));
}

const CEILINGS: Readonly<Record<string, number>> = {
  'src/client/features/bookshelf/ui.css': 5,
  'src/client/features/fireworks/ui.css': 1,
  'src/client/features/hanging/ui.css': 6,
  'src/client/features/jukebox/ui.css': 2,
  'src/client/features/projector/ui.css': 2,
  'src/client/features/whiteboard/ui.css': 8,
  'src/client/lite.css': 24,
  'src/client/login.css': 15,
  'src/client/ui/accounts.css': 4,
  'src/client/ui/ask.css': 6,
  'src/client/ui/boards.css': 30,
  'src/client/ui/changes.css': 25,
  'src/client/ui/dictate.css': 4,
  'src/client/ui/floorplan.css': 5,
  'src/client/ui/github/pulldiff.css': 29,
  'src/client/ui/github/windows.css': 45,
  'src/client/ui/litesuggest.css': 2,
  'src/client/ui/markdown.css': 17,
  'src/client/ui/meeting.css': 23,
  'src/client/ui/palette.css': 9,
  'src/client/ui/prompt.css': 6,
  'src/client/ui/prompts.css': 17,
  'src/client/ui/provider.css': 14,
  'src/client/ui/queue.css': 16,
  'src/client/ui/repos.css': 5,
  'src/client/ui/services.css': 3,
  'src/client/ui/signins.css': 5,
  'src/client/ui/team.css': 12,
  'src/client/ui/terminal.css': 9,
  'src/client/ui/termtabs.css': 8,
  'src/client/ui/upgrade.css': 11,
};

test('the scale keeps Chinese at 12px or more and weights at Semibold or less', () => {
  const css = read('src/client/ui/kit/type.css');
  const sizes = Object.fromEntries([...css.matchAll(/--ui-fs-([a-z]+):\s*([\d.]+)px/g)].map((m) => [m[1], Number(m[2])]));
  for (const name of ['title', 'heading', 'body', 'label', 'caption', 'note', 'micro', 'mono', 'meta', 'kbd']) assert.ok(name in sizes, `--ui-fs-${name}`);
  // Only the monospace sizes for key caps, times and numbers may go under 12.
  for (const [name, px] of Object.entries(sizes)) assert.ok(px >= (name === 'meta' || name === 'kbd' ? 11 : 12), `--ui-fs-${name} is ${px}px`);
  for (const m of css.matchAll(/--ui-fw-[a-z]+:\s*(\d+)/g)) assert.ok(Number(m[1]) <= 600, m[0]);
  assert.match(css, /--ui-font:[^;]*'PingFang SC'/);
  // The interface kit and the old windows' base both load it.
  assert.match(read('src/client/ui/kit/index.ts'), /import '\.\/type\.css'/);
  assert.match(read('src/client/styles/base.css'), /@import '\.\.\/ui\/kit\/type\.css'/);
});

test('stylesheets size their text with the scale, not with pixels of their own', () => {
  const over: string[] = [];
  for (const file of stylesheets()) {
    if (file === 'src/client/ui/kit/type.css') continue;
    const found = literals(read(file));
    const ceiling = CEILINGS[file] ?? 0;
    if (found.length > ceiling) over.push(`${file}: ${found.length} (most ${ceiling}): ${found.slice(0, 3).join(', ')}`);
  }
  assert.deepEqual(over, [], 'use var(--ui-fs-*) and var(--ui-fw-*) from ui/kit/type.css, or say why with /* type: … */');
});

test('the sizes under 12px are only used in the monospace font, or on a line that says it holds digits', () => {
  const small: string[] = [];
  for (const file of stylesheets()) {
    if (file.startsWith('src/client/ui/kit/type.css')) continue;
    read(file).split('\n').forEach((line, i) => {
      if (/var\(--ui-fs-(?:meta|kbd)\)/.test(line) && !/--ui-mono|monospace/.test(line) && !line.includes('/* type:')) small.push(`${file}:${i + 1}`);
    });
  }
  assert.deepEqual(small, [], 'Chinese needs --ui-fs-micro (12px) or more');
});

test('the list of stylesheets still on pixels only gets shorter', () => {
  const files = new Set(stylesheets());
  for (const [file, ceiling] of Object.entries(CEILINGS)) {
    assert.ok(files.has(file), `${file} is gone: take it off CEILINGS`);
    const n = literals(read(file)).length;
    assert.ok(n > 0, `${file} has no literals left: take it off CEILINGS`);
    assert.ok(n <= ceiling, `${file}: ${n} (most ${ceiling})`);
  }
});

test('scene text uses the scene font and stays readable', () => {
  assert.match(SCENE_FONT, /'PingFang SC'/);
  assert.ok(Math.max(...Object.values(SCENE_WEIGHT)) <= 700);
  assert.ok(NAME_TAG_PX.min >= 13 && NAME_TAG_PX.most > NAME_TAG_PX.min);
  assert.ok(TASK_CARD.body >= 16 && TASK_CARD.chip >= 15);
  assert.ok(TASK_CARD_PX.min >= 12 && TASK_CARD_PX.most > TASK_CARD_PX.min);
  for (const file of ['src/client/world/toon.ts', 'src/client/world/scene-label.ts', 'src/client/world/desksigns.ts', 'src/client/features/boards/world.ts', 'src/client/features/boards/machine.ts']) {
    const src = read(file);
    assert.doesNotMatch(src, /Nunito/, `${file} names a font that never loads`);
    assert.doesNotMatch(src, /[`'"](?:800|900) /, `${file} draws heavier than the scene's weights`);
  }
});

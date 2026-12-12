import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { botCopy, whyNot } from '../src/client/features/boardbots/copy.js';
import { interactionAvailable } from '../src/client/interaction.js';
import { BOT_KINDS, type NotConnected } from '../src/shared/boardbots.js';
import { getLanguage, setLanguage } from '../src/client/i18n/index.js';
import type { Interactable } from '../src/client/world/types.js';
import chinese from '../src/client/i18n/locales/zh-CN.json';
import english from '../src/client/i18n/locales/en.json';

const station = { kind: 'station', deskId: 'station-pulls', x: 0, z: 0, radius: 1 } as Interactable;
const empty = { room: false, note: null, carrying: false, observer: true } as const;

test('in a herdr floor you can use a board robot’s kiosk with E, and still nothing at an empty desk', () => {
  assert.equal(interactionAvailable(station, 'E', empty), true);
  // The robots hand nobody work here: only E, which opens their list.
  for (const key of ['P', 'R', 'X', 'B', 'C', 'O', 'L'] as const) assert.equal(interactionAvailable(station, key, empty), false, key);
  const desk = { kind: 'desk', deskId: 'desk-1', x: 0, z: 0, radius: 1 } as Interactable;
  for (const key of ['E', 'P', 'B'] as const) assert.equal(interactionAvailable(desk, key, empty), false, key);
  // The native office is unchanged: a robot takes a prompt with E or P.
  assert.equal(interactionAvailable(station, 'P', { ...empty, observer: false }), true);
});

test('the robots’ words say what they show, never that employees are managed in herdr, in both languages', () => {
  const before = getLanguage();
  try {
    for (const locale of ['zh-CN', 'en']) {
      setLanguage(locale);
      for (const kind of BOT_KINDS) {
        const c = botCopy(kind);
        for (const line of Object.values(c)) {
          assert.ok(line.trim(), `${locale} ${kind}`);
          assert.doesNotMatch(line, /managed in herdr|由 herdr 管理|merge|合并|comment|评论|Ask me|向我/i, `${locale} ${kind}: ${line}`);
        }
      }
    }
    setLanguage('zh-CN');
    assert.deepEqual(BOT_KINDS.map((k) => botCopy(k).name), ['PR 机器人', '议题机器人', '任务队列机器人']);
  } finally {
    setLanguage(before);
  }
});

test('every word the robots use is in both dictionaries, with no full stop at the end and no emoji', () => {
  const dir = path.join(import.meta.dirname, '../src/client/features/boardbots');
  const keys = new Set<string>();
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.ts'))) {
    for (const m of readFileSync(path.join(dir, file), 'utf8').matchAll(/\btrf?\(\s*"((?:[^"\\]|\\.)*)"/g)) keys.add(m[1]);
  }
  assert.ok(keys.size > 30);
  const zh = chinese.messages as Record<string, string>;
  const en = english.messages as Record<string, string>;
  for (const key of keys) {
    assert.ok(key in zh && key in en, `missing from a dictionary: ${key}`);
    for (const text of [zh[key], en[key]]) {
      assert.doesNotMatch(text, /[.。]$/, `ends with a full stop: ${text}`);
      assert.doesNotMatch(text, /\p{Extended_Pictographic}/u, `has an emoji: ${text}`);
    }
  }
  for (const why of ['no-repo', 'no-gh', 'gh-signed-out', 'no-dispatch', 'no-herdr'] as NotConnected[]) assert.ok(whyNot(why).length > 5);
});

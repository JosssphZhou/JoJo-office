import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { COPY_EXCEPTIONS } from './copy-exceptions.js';

// The interface copy rules, checked on every dictionary in src/client/i18n/locales, so new entries and new
// languages are held to them too. The keys are source text in code; the values are what people read.
const dir = path.join(import.meta.dirname, '../src/client/i18n/locales');
const dictionaries = readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => {
  const d = JSON.parse(readFileSync(path.join(dir, f), 'utf8')) as { locale: string; messages: Record<string, string> };
  return { locale: d.locale, messages: d.messages };
});

/** Pictographs and the emoji variation selector. The ↗ that marks a link opening elsewhere is the one allowed arrow. */
const EMOJI = /(?!↗)\p{Extended_Pictographic}|️|[●♪✎✓]/u;
const PERIOD_END = /(?<![.。])[.。][」”’"')）)]*$/;
const PAIR = /[（(]([^（()）]*)[）)]/g;

/** A bracket that only names a key, a count, a placeholder or a state is not an explanation. */
const BRACKET_OK = [
  /^(Esc|Tab|Ctrl\+\S+|⌘\S*|Shift\+\S+|[A-Z0-9])$/,
  /^[\s{}\d/,·]*$/,
  /^\{\d\}( of | ?\/ ?)\{\d\}$/,
  /^(you|你|draft|草稿|optional|可选|all models|所有模型|up next|即将开始|started by \{0\}|由 \{0\} 发起)$/,
];

const explanations = (text: string): string[] =>
  [...text.matchAll(PAIR)].map((m) => m[1]).filter((inner) => !BRACKET_OK.some((ok) => ok.test(inner.trim())));

const placeholders = (text: string): string[] => [...text.matchAll(/\{\d+\}/g)].map((m) => m[0]).sort();

test('the built-in dictionaries cover the same sentences with the same placeholders', () => {
  const [zh, en] = ['zh-CN', 'en'].map((locale) => dictionaries.find((d) => d.locale === locale)!.messages);
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort());
  // English counts things with `{1}` for the plural ending; another language may leave a placeholder out, never add one.
  const broken: string[] = [];
  for (const { locale, messages } of dictionaries)
    for (const [key, value] of Object.entries(messages)) {
      const wanted = new Set(placeholders(key));
      const same = locale === 'en' ? placeholders(key).join() === placeholders(value).join() : placeholders(value).every((p) => wanted.has(p));
      if (!same) broken.push(`${locale}: ${key} => ${value}`);
    }
  assert.deepEqual(broken, []);
});

test('interface copy has no emoji, no closing full stop and no bracketed explanation', () => {
  const found: string[] = [];
  for (const { locale, messages } of dictionaries)
    for (const [key, value] of Object.entries(messages)) {
      if (Object.hasOwn(COPY_EXCEPTIONS, key)) continue;
      if (EMOJI.test(value)) found.push(`${locale}  emoji      ${key} => ${value}`);
      if (PERIOD_END.test(value)) found.push(`${locale}  full stop  ${key} => ${value}`);
      for (const inner of explanations(value)) found.push(`${locale}  bracket    ${key} => ${value}  [${inner}]`);
    }
  assert.deepEqual(found, [], `Fix the copy, or add the entry to tests/copy-exceptions.ts with a reason:\n${found.join('\n')}`);
});

// The 「·」 separator is not used anywhere people read: a hint that reads as a sentence takes a comma, a list of facts a wide space
// (U+2003), or the facts go on their own line or in their own badge. Dictionary keys are source text and may still hold one.
const DOT = '·';
test('no dictionary value uses the 「·」 separator', () => {
  const found = dictionaries.flatMap(({ locale, messages }) => Object.entries(messages).filter(([, v]) => v.includes(DOT)).map(([k, v]) => `${locale}: ${k} => ${v}`));
  assert.deepEqual(found, []);
});

/** Where a 「·」 in the code is not copy: a pattern that strips or matches one in text from elsewhere, and features other branches own. */
const DOT_ALLOWED = ['src/client/ui/plain.ts', 'src/client/features/linear/copy.ts', 'src/client/features/slot/', 'src/client/features/owl/'];
const KEY = /\btrf?\(\s*(["'`])((?:\\.|(?!\1).)*)\1/g;

test('the interface code writes no 「·」 separator of its own', () => {
  const root = path.join(import.meta.dirname, '..');
  const files = (dir: string): string[] => readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(`${dir}/${e.name}`) : /\.(ts|html|css)$/.test(e.name) ? [`${dir}/${e.name}`] : []));
  const found: string[] = [];
  for (const file of [...files('src/client'), ...files('src/shared')]) {
    if (file.includes('/i18n/locales/') || DOT_ALLOWED.some((a) => file.startsWith(a))) continue;
    readFileSync(path.join(root, file), 'utf8').split('\n').forEach((line, i) => {
      const t = line.trim();
      if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*') || t.startsWith('<title data-i18n=')) return;
      if (line.replace(KEY, '').includes(DOT)) found.push(`${file}:${i + 1}  ${t.slice(0, 120)}`);
    });
  }
  assert.deepEqual(found, []);
});

// The interface says what is, not how to use it or why: no instructions, no reassurance, no advice after an error.
// How to work things is said in two places only, the controls page (ui/help.ts) and the key caps in the hint bar.
const EXPLAINS = /可以|可乘|(?<![邀申])请(?!求)|点击|点一下|首次|较慢|即可/;
/** Where those words belong: the controls page, the key caps a hint shows, a brief a worker reads, and the invite a teammate is sent. */
const EXPLAINS_OK = new Set([
  ...[...readFileSync(path.join(import.meta.dirname, '../src/client/ui/help.ts'), 'utf8').matchAll(/\btrf?\(\s*(["'`])((?:\\.|(?!\1).)*)\1/g)].map((m) => m[2].replace(/\\(.)/g, '$1')),
  'Click', 'E / Click', 'Click / E', 'Press a key or click to look around', 'Click to look around',
  // The visitor rules in the boss's own words (2026-10-03): the switch's name and the one line a visitor walked out is told.
  'Can see terminals', 'Security asked you to go to the lobby',
  // The skill cards' lines are the boss's own wording (2026-10-08), shown only while a card is held up; 请 here is asking someone for an opinion.
  'Ask ChatGPT Pro for a written opinion',
]);
/** The invite message a teammate gets (ui/team.ts) is instructions for them, sent as it is. */
const INVITE_TEXT = /invite|ssh|SSH|Tailscale|tunnel|localhost|Share…/;

test('interface copy does not explain or instruct', () => {
  const zh = dictionaries.find((d) => d.locale === 'zh-CN')!.messages;
  const found = Object.entries(zh).filter(([k, v]) => EXPLAINS.test(v) && !EXPLAINS_OK.has(k) && !INVITE_TEXT.test(k)).map(([k, v]) => `${k} => ${v}`);
  assert.deepEqual(found, [], 'say what is, or move it to the controls page');
});

test('every exception names a sentence that is still in the dictionary', () => {
  const keys = new Set(dictionaries.flatMap((d) => Object.keys(d.messages)));
  assert.deepEqual(Object.keys(COPY_EXCEPTIONS).filter((k) => !keys.has(k)), []);
});

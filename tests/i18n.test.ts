import test from 'node:test';
import assert from 'node:assert/strict';
import { tr, trf } from '../src/client/i18n/index.js';

test('Chinese status copy preserves untrusted names verbatim, including replacement tokens', () => {
  const name = '<script>$& ${HOME} {0} {1} 💻</script>';
  assert.equal(trf('{0} exited', name), `${name} 已退出`);
  assert.equal(tr('unknown user task: ' + name), 'unknown user task: ' + name);
});

test('language preference persists locally, rejects unknown values and handles unavailable storage', async () => {
  const { setLanguage, readLanguage, getLanguage, LANGUAGE_KEY, placeLabel } = await import('../src/client/i18n/index.js');
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let saved: string | null = null;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: () => saved,
    setItem: (key: string, value: string) => { assert.equal(key, LANGUAGE_KEY); saved = value; },
  } });
  try {
    assert.equal(readLanguage(), 'zh-CN');
    assert.equal(setLanguage('en'), true);
    assert.equal(saved, 'en');
    assert.equal(readLanguage(), 'en');
    assert.equal(tr('Settings'), 'Settings');
    assert.equal(placeLabel('Desk 7'), 'Desk 7');
    assert.equal(trf('{0} needs you', '小林 {1} $&'), '小林 {1} $& needs you');
    assert.equal(setLanguage('https://untrusted.invalid'), false);
    assert.equal(getLanguage(), 'en');
    saved = 'removed-language';
    assert.equal(readLanguage(), 'zh-CN');
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('Storage disabled'); } });
    assert.equal(readLanguage(), 'zh-CN');
    assert.equal(setLanguage('zh-CN'), false);
    assert.equal(getLanguage(), 'en');
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else Reflect.deleteProperty(globalThis, 'localStorage');
    setLanguage('zh-CN');
  }
  assert.equal(tr('Settings'), '设置');
  assert.equal(placeLabel('Desk 7'), '办公桌 7');
});

test('with no saved language the page follows the browser: Chinese for zh, English for everything else', async () => {
  const { readLanguage, browserLanguage } = await import('../src/client/i18n/index.js');
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => null, setItem() {} } });
  try {
    for (const zh of ['zh', 'zh-CN', 'zh-TW', 'zh-Hant-HK', 'ZH-cn']) assert.equal(readLanguage(zh), 'zh-CN', zh);
    for (const other of ['en', 'en-US', 'ja', 'de-DE', 'fr', '']) assert.equal(readLanguage(other), 'en', other);
    // With no argument it reads the browser's own language (the test setup's browser is Chinese).
    assert.equal(browserLanguage(), 'zh-CN');
    // A saved choice wins over the browser, and an unknown saved value is ignored.
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => 'zh-CN', setItem() {} } });
    assert.equal(readLanguage('en-US'), 'zh-CN');
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => 'klingon', setItem() {} } });
    assert.equal(readLanguage('en-US'), 'en');
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('Storage disabled'); } });
    assert.equal(readLanguage('de'), 'en');
    assert.equal(readLanguage('zh-CN'), 'zh-CN');
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});

test('dictionary fallback never treats object properties as translations', () => {
  for (const source of ['__proto__', 'constructor', 'toString', '<b>unknown user task</b>']) assert.equal(tr(source), source);
});

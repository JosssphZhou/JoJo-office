import test from 'node:test';
import assert from 'node:assert/strict';
import { idleScreen } from '../src/client/features/bossoffice/screen.js';
import { setLanguage } from '../src/client/i18n/index.js';

// Record real canvas copy without requiring a GPU in the Node test runner. The instruction is J's key cap and the words after it.
test('the boss monitor redraws its title and play instruction in the selected language', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const labels: string[] = [];
  const context = new Proxy({
    fillText: (text: string) => labels.push(text),
    strokeText: (text: string) => labels.push(text),
    measureText: (text: string) => ({ width: text.length * 20 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
  }, { get: (target, key) => Reflect.get(target, key) ?? (() => {}) });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {
    createElement: () => ({ getContext: () => context }),
  } });
  try {
    for (const [locale, title, instruction] of [
      ['en', 'Balatro', 'Play'],
      ['zh-CN', '小丑牌', '开一局'],
    ]) {
      setLanguage(locale);
      labels.length = 0;
      const screen = idleScreen();
      assert.ok(labels.includes(title), `${locale}: title`);
      assert.ok(labels.includes(instruction) && labels.includes('J'), `${locale}: instruction`);
      labels.length = 0;
      screen.tick(1);
      assert.ok(labels.includes(instruction) && labels.includes('J'), `${locale}: animated instruction`);
      screen.texture.dispose();
    }
  } finally {
    setLanguage('zh-CN');
    if (original) Object.defineProperty(globalThis, 'document', original);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});

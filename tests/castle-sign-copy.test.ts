import test from 'node:test';
import assert from 'node:assert/strict';
import { getLanguage, setLanguage } from '../src/client/i18n/index.js';
import { labelCopy } from '../src/client/features/label-layout/content.js';
import { titleOf } from '../src/client/shared/worker-title.js';

test('castle decision labels follow the language while an ordinary employee with the same name stays verbatim', () => {
  const before = getLanguage();
  const decision = {
    id: 'decision:a-example',
    name: '真实决策标题 {0} $&',
    status: 'needs_input' as const,
    headLabel: { name: '待决策', task: '真实决策标题 {0} $&' },
  };
  try {
    for (const [locale, expected] of [['en', 'Pending decisions'], ['zh-CN', '待决策']]) {
      assert.equal(setLanguage(locale), true);
      assert.equal(titleOf(decision), expected);
      assert.equal(labelCopy(decision).name, expected);
      const employee = { ...decision, id: 'herdr:employee' };
      assert.equal(titleOf(employee), '待决策');
      assert.equal(labelCopy(employee).name, '待决策');
    }
  } finally {
    setLanguage(before);
  }
});

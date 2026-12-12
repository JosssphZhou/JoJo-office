import { deskError } from '../src/client/features/staffcard/copy.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { setLanguage } from '../src/client/i18n/index.js';
import { statusText } from '../src/client/i18n/worker-status.js';
import { petName } from '../src/client/i18n/pets.js';
import { titleOf } from '../src/client/features/staffcard/logic.js';
import { boardTitle, boardNote, columnLabel, displayBoard } from '../src/client/features/linear/copy.js';
import { emptyColumns } from '../src/shared/linear.js';

test('merged features use the selected language while names and topics stay verbatim', () => {
  try {
    for (const locale of ['zh-CN', 'en']) {
      setLanguage(locale);
      const en = locale === 'en';
      assert.equal(statusText('offline'), en ? 'ASLEEP' : '睡着了');
      assert.equal(statusText('needs_input'), en ? 'NEEDS YOU' : '等你回复');
      assert.equal(petName('不理'), en ? 'Buli' : '不理');
      assert.equal(petName('卡皮'), en ? 'Kapi' : '卡皮');
      assert.equal(petName('自定义猫 {0} $&'), '自定义猫 {0} $&');
      assert.equal(titleOf({ name: 'worker', topic: '用户任务 {0}' }), '用户任务 {0}');
      assert.equal(columnLabel('todo'), en ? 'To do' : '待办');
      assert.equal(boardNote('Linear 读取失败，显示 12 分钟前的内容'), en ? 'Could not load Linear; showing data from 12 minutes ago' : 'Linear 读取失败，显示 12 分钟前的内容');
      assert.equal(boardNote('用户消息 {0}'), '用户消息 {0}');
      assert.equal(boardNote('Settings'), 'Settings');
      assert.equal(deskError('Settings'), 'Settings');
      assert.equal(deskError('这个员工已经不在了。'), en ? 'This employee is no longer here' : '该员工已不存在');
      const live = { kind: 'project' as const, title: 'User project', columns: [{key:'todo' as const, label:'待办', total:1, cards:[{title:'示例：排查录音漏字',identifier:'示例-101',url:''}]}], url:'', readAt:0 };
      assert.equal(displayBoard(live), live, 'real issue titles must not enter a translation lookup');
      const sample = displayBoard({ ...live, note: '示例数据：这台电脑上没有找到 Linear 密钥' });
      assert.equal(sample.columns[0].cards[0].title, en ? 'Sample: Investigate missing words in recordings' : '示例：排查录音漏字');
      assert.equal(sample.columns[0].cards[0].identifier, en ? 'SAMPLE-101' : '示例-101');
      assert.equal(boardTitle({ kind: 'project', title: '今天三件事', columns: emptyColumns(), url: '', readAt: 0 }), '今天三件事');
    }
  } finally { setLanguage('zh-CN'); }
});

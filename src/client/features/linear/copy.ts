import type { LinearBoard, ColumnKey } from '../../../shared/linear';
import { tr, trf } from '../../i18n';
export const columnLabel = (key: ColumnKey): string => tr({ todo: 'To do', doing: 'In progress', done: 'Done' }[key]);
export const boardTitle = (b: LinearBoard): string => b.kind === 'today' ? tr('Today’s three priorities') : b.title;
export function boardNote(note: string): string {
  const stale = /^Linear 读取失败，显示 (\d+) 分钟前的内容$/.exec(note);
  if (stale) return trf('Could not load Linear; showing data from {0} minutes ago', stale[1]);
  const keys: Record<string, string> = {"正在读取 Linear…": "Loading Linear…", "这一层还没有对应的 Linear 项目": "No Linear project is linked to this floor", "Linear 还没有读到，稍后再点": "Linear is still loading; try again shortly", "Linear · 带「今天」标签的条目": "Linear · Today’s tagged issues", "Linear · 项目看板": "Linear · Project board", "示例数据：这台电脑上没有找到 Linear 密钥": "Sample data: no Linear key found on this computer", "Linear 读取失败": "Could not load Linear", "Linear 里还没有带「今天」标签的条目": "No issues tagged for today in Linear yet"};
  return Object.hasOwn(keys, note) ? tr(keys[note]) : note;
}

const samples: Record<string, string> = {
  "示例：排查录音漏字": "Sample: Investigate missing words in recordings",
  "示例：官网首屏放下载入口": "Sample: Add a download link to the home page",
  "示例：重新核对首发清单": "Sample: Recheck the launch checklist",
  "示例：安装包签名后再测一遍": "Sample: Retest the signed installer",
  "示例：把设置页的说明改短": "Sample: Shorten the settings descriptions",
  "示例：给搜索结果加时间筛选": "Sample: Add a date filter to search results",
  "示例：这一条会被挤到第六张": "Sample: This issue will be sixth in the list",
  "示例：修好托盘图标闪烁": "Sample: Fix the flickering tray icon",
  "示例：合并语音转写的审查意见": "Sample: Address transcription review feedback"
};
/** Only the server's explicit sample-data board is translated; real issue titles are never looked up. */
export function displayBoard(b: LinearBoard): LinearBoard {
  if (b.note !== '示例数据：这台电脑上没有找到 Linear 密钥') return b;
  return { ...b, columns: b.columns.map(col => ({ ...col, cards: col.cards.map(c => ({
    ...c, title: Object.hasOwn(samples, c.title) ? tr(samples[c.title]) : c.title, identifier: c.identifier.replace(/^示例-(\d+)$/, (_, n: string) => trf('SAMPLE-{0}', n)),
  })) })) };
}

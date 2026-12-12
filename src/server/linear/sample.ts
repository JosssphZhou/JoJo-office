// Cards shown when this machine has no Linear key, so the whole board can still be seen working.
import type { LinearNode } from '../../shared/linear.js';

const at = (hoursAgo: number, now: number) => new Date(now - hoursAgo * 3600_000).toISOString();

/** A handful of made-up issues across all three columns; `seed` varies the numbers between boards. */
export function sampleNodes(now: number, seed = 100): LinearNode[] {
  const mk = (n: number, title: string, stateType: string, priority: number, hours: number, closed = false): LinearNode => ({
    identifier: `示例-${seed + n}`,
    title,
    url: 'https://linear.app',
    stateType,
    priority,
    createdAt: at(hours + 48, now),
    updatedAt: at(hours, now),
    completedAt: closed ? at(0, now) : null,
  });
  return [
    mk(1, '示例：排查录音漏字', 'started', 2, 1),
    mk(2, '示例：官网首屏放下载入口', 'started', 3, 3),
    mk(3, '示例：重新核对首发清单', 'unstarted', 1, 5),
    mk(4, '示例：安装包签名后再测一遍', 'unstarted', 2, 6),
    mk(5, '示例：把设置页的说明改短', 'backlog', 0, 7),
    mk(6, '示例：给搜索结果加时间筛选', 'backlog', 0, 8),
    mk(7, '示例：这一条会被挤到第六张', 'backlog', 0, 9),
    mk(8, '示例：修好托盘图标闪烁', 'completed', 2, 2, true),
    mk(9, '示例：合并语音转写的审查意见', 'completed', 3, 4, true),
  ];
}

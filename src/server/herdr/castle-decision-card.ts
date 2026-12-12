import { createHash } from 'node:crypto';
import type { DecisionOption } from '../../shared/castle.js';

/** Optional structured lines in an otherwise ordinary Markdown question; no HTML is interpreted. */
export function decisionCard(body: string, fallback: string): { waiting: string; options: DecisionOption[] } {
  const waiting = /^(?:谁在等|等待者)\s*[：:]\s*(.+)$/m.exec(body)?.[1].trim() ?? fallback;
  const recommendation = /^(?:推荐选项|推荐)\s*[：:]\s*(.+)$/m.exec(body)?.[1].trim();
  const options: DecisionOption[] = [];
  let section = false;
  for (const line of body.split(/\r?\n/)) {
    if (/^#{1,6}\s+(?:选项|方案|Options)\s*[:：]?\s*$/i.test(line) || /^选项\s*[:：]\s*$/.test(line)) { section = true; continue; }
    if (/^#{1,6}\s/.test(line) || /^(?:推荐|谁在等|等待者)/.test(line)) section = false;
    const match = section && /^\s*(?:[-*]|\d+[.、])\s+(.+)$/.exec(line);
    if (!match || options.length >= 8) continue;
    const text = match[1].replace(/\*\*/g, '').replace(/[（(]推荐[）)]/g, '').trim().slice(0, 300);
    if (!text) continue;
    options.push({ id: createHash('sha256').update(text).digest('hex').slice(0, 24), text, recommended: /[（(]推荐[）)]/.test(match[1]) || (!!recommendation && (text === recommendation || text.startsWith(recommendation + '：') || text.startsWith(recommendation + ':'))) });
  }
  return { waiting: waiting.slice(0, 120), options: options.sort((a, b) => Number(b.recommended) - Number(a.recommended)) };
}

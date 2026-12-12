import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import type { DispatchJudgement, DispatchAssignment, DispatchJudgementSummary } from '../../shared/dispatch-judgement.js';
import type { DispatchRecord } from '../herdr/dispatches.js';

const word = (v: unknown, limit = 160): string => typeof v === 'string' ? v.trim().slice(0, limit) : '';
const probability = (v: unknown): number | undefined => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1 ? v : undefined;
const at = (v: unknown): number => typeof v === 'number' && Number.isFinite(v) ? v : Date.parse(word(v)) || 0;

function assignment(e: any): DispatchAssignment | undefined {
  const model = word(e?.model);
  return model ? { model, ...(word(e.executor) ? { executor: word(e.executor) } : {}), ...(word(e.effort) ? { effort: word(e.effort) } : {}) } : undefined;
}

function decision(e: any): DispatchJudgement | undefined {
  if (e?.type !== 'decision' || e.point !== 'dispatch' || !word(e.id)) return;
  const confidence = probability(e.confidence);
  if (confidence === undefined || !e.options || typeof e.options !== 'object' || Array.isArray(e.options)) return;
  const options = Object.entries(e.options).slice(0, 12).flatMap(([key, value]) => {
    const [executor, model, effort] = key.split(':');
    if (!executor || !model || key.length > 160) return [];
    const p = probability(e.probabilities?.[key]);
    return [{ key, executor, model, ...(effort ? { effort } : {}), description: word(value, 800), ...(p !== undefined ? { probability: p } : {}) }];
  });
  const choice = word(e.jev_choice || e.answer);
  if (!options.some(o => o.key === choice)) return;
  const runnerUp = options.filter(o => o.key !== choice && o.probability !== undefined).sort((a, b) => b.probability! - a.probability!)[0]?.key;
  return {
    id: word(e.id), ts: at(e.ts), title: word(e.task_title, 512), question: word(e.question, 2048),
    choice, confidence, uncertain: e.disposition === 'handback' || (probability(e.threshold) !== undefined && confidence < e.threshold),
    overridden: false, options, ...(runnerUp ? { runnerUp } : {}),
  };
}

function withAssignment(base: DispatchJudgement, e: any, actual: DispatchAssignment | undefined): DispatchJudgement {
  const selected = base.options.find(o => o.key === base.choice)!;
  const overridden = !!actual && (actual.model !== selected.model || (!!actual.executor && actual.executor !== selected.executor) || (!!actual.effort && actual.effort !== selected.effort));
  return { ...base, title: word(e.task, 512) || base.title, ...(actual ? { actual } : {}), overridden };
}

/** Reads a bounded end of the log; uncertain decisions use the first same-task dispatch within ten minutes. */
export function readJudgedDispatches(file: string, tail: number): DispatchRecord[] {
  let text = '';
  try {
    const fd = openSync(file, 'r');
    try {
      const size = fstatSync(fd).size, len = Math.min(size, tail);
      const buf = Buffer.alloc(len);
      readSync(fd, buf, 0, len, size - len);
      text = buf.toString('utf8');
    } finally { closeSync(fd); }
  } catch { return []; }
  const rows: any[] = [];
  for (const line of text.split('\n')) {
    try { const e = JSON.parse(line); if (e && typeof e === 'object') rows.push(e); } catch { /* Cut or malformed rows are unavailable, not invented facts. */ }
  }
  const byId = new Map<string, DispatchJudgement>();
  const byRun = new Map<string, DispatchJudgement>();
  const dispatches = rows.filter(e => e.type === 'dispatch' && word(e.target));
  const taskId = (e: any): string => typeof e.task_id === 'string' ? e.task_id.trim() : '';
  const byTask = new Map<string, any[]>();
  for (const e of [...dispatches].sort((a, b) => at(a.ts) - at(b.ts))) {
    const task = taskId(e);
    if (task) {
      const list = byTask.get(task) ?? [];
      list.push(e); byTask.set(task, list);
    }
  }
  const uncertainAtDispatch = new Map<any, DispatchJudgement[]>();
  const timedUncertain = new Set<string>();
  for (const e of rows) {
    const d = decision(e);
    if (!d) continue;
    byId.set(d.id, d);
    if (word(e.run_id)) byRun.set(word(e.run_id), d);
    if (d.uncertain && taskId(e)) {
      timedUncertain.add(d.id);
      const next = d.ts > 0 ? byTask.get(taskId(e))?.find(sent => at(sent.ts) > d.ts && at(sent.ts) - d.ts <= 10 * 60 * 1000) : undefined;
      if (next) uncertainAtDispatch.set(next, [...(uncertainAtDispatch.get(next) ?? []), d]);
    }
  }
  const out: DispatchRecord[] = [];
  for (const e of dispatches) {
    const actual = assignment({ model: e.actual?.model ?? e.model, executor: e.actual?.executor ?? e.executor, effort: e.actual?.effort ?? e.effort });
    const linked = byId.get(word(e.caused_by)) ?? byRun.get(word(e.run_id));
    const base = linked && !timedUncertain.has(linked.id) ? linked : undefined;
    let judgement = base ? withAssignment(base, e, actual) : undefined;
    if (judgement) byId.set(judgement.id, judgement);
    const uncertain = uncertainAtDispatch.get(e) ?? [];
    for (const d of uncertain) byId.set(d.id, withAssignment(d, e, actual));
    if (uncertain.length) {
      const latest = [...uncertain].sort((a, b) => b.ts - a.ts)[0];
      judgement = byId.get(latest.id);
    }
    out.push({ id: word(e.id) || `${e.ts}-${e.target}`, target: word(e.target), model: actual?.model ?? '', task: word(e.task, 512), ts: at(e.ts) || Date.now(), executor: actual?.executor ?? '', ...(word(e.run_id) ? { runId: word(e.run_id) } : {}), ...(actual?.effort ? { effort: actual.effort } : {}), ...(judgement ? { judgement } : {}) });
  }
  const recent: DispatchJudgementSummary[] = [...byId.values()].sort((a, b) => b.ts - a.ts).slice(0, 10).map(({ question: _q, options: _o, ...summary }) => summary);
  return out.map(d => d.judgement ? { ...d, recentJudgements: recent } : d);
}

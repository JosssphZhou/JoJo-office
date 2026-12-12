import type { DispatchAssignment, DispatchJudgementSummary } from '../../../shared/dispatch-judgement';
import { tr, trf } from '../../i18n';
import { modelName } from '../deliverables/logic';

/** Human names for the combinations in the record, without exposing routing identifiers. */
export function assignmentName(a: DispatchAssignment): string {
  const codex = /^gpt-[\d.]+-(sol|luna|astra)$/.exec(a.model);
  if (codex) return `Codex ${codex[1][0].toUpperCase()}${codex[1].slice(1)}`;
  if (/^gemini-/.test(a.model)) return a.model.split('-').map(s => s[0].toUpperCase() + s.slice(1)).join(' ');
  if (/^grok/.test(a.model)) return 'Grok';
  return modelName(a.model);
}
export function choiceName(key: string): string {
  const [executor, model, effort] = key.split(':');
  return assignmentName({ executor, model: model ?? '', effort });
}

export function judgementSummary(d: DispatchJudgementSummary): string {
  const confidence = d.confidence.toFixed(2), selected = choiceName(d.choice);
  if (d.uncertain) return d.actual
    ? trf('Unsure {0}, manager chose {1}', confidence, assignmentName(d.actual))
    : trf('Unsure {0}, awaiting assignment', confidence);
  if (d.overridden && d.actual) return trf('Suggested {0}, manager changed to {1}; confidence {2}', selected, assignmentName(d.actual), confidence);
  return trf('{0}, confidence {1}', selected, confidence);
}

/** Record text uses the same product wording as the interface. */
export const recordText = (text: string): string => text.replace(/JEV/gi, tr('Dispatch judgement'));

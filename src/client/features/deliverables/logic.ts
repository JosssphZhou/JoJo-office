// The staff card's model and task rows, apart from the page: what a model is called, what a stage is
// called, and which stages put a marker over an employee's head.
import { tr } from '../../i18n';
import { claudeModelName } from '../../../shared/providers';
import type { StaffDetails, TaskStage } from '../../../shared/protocol';

const cap = (word: string) => word[0].toUpperCase() + word.slice(1);

/**
 * A model id as a person says it: "Claude Opus 5.5" for `claude-opus-5-5`, "GPT-6 Astra" for
 * `gpt-6-astra`. An id that is neither stays as it is: the card doesn't guess a name.
 */
export function modelName(id: string): string {
  const claude = claudeModelName(id);
  if (claude) return `Claude ${claude}`;
  const gpt = /^gpt-(\d+(?:\.\d+)?)(?:-([a-z][a-z0-9-]*))?$/.exec(id);
  return gpt ? `GPT-${gpt[1]}${gpt[2] ? ` ${gpt[2].split('-').map(cap).join(' ')}` : ''}` : id;
}

/** A model with its reasoning effort: "GPT-6 Astra, high". */
export const modelWithEffort = (model: string, effort?: string): string => (effort ? `${modelName(model)}\u2003${effort}` : modelName(model));

export function stageText(stage: TaskStage): string {
  switch (stage) {
    case 'working': return tr("In progress");
    case 'blocked': return tr("Blocked");
    case 'returned': return tr("Handed back");
    case 'merged': return tr("Merged");
  }
}

/** The stages that show over an employee's head: the ones the boss may need to act on or has been waiting for. Working is how it looks already. */
export function markerOf(stage: TaskStage | undefined): { text: string; bg: string; color: string } | undefined {
  switch (stage) {
    case 'returned': return { text: `📬 ${tr("Handed back")}`, bg: '#06d6a0', color: '#2b2d42' };
    case 'merged': return { text: `✅ ${tr("Merged")}`, bg: '#8ecae6', color: '#2b2d42' };
    case 'blocked': return { text: `⛔ ${tr("Blocked")}`, bg: '#ef476f', color: '#fffaf3' };
    default: return undefined;
  }
}

export interface ModelRows {
  /** What his session runs on, or undefined (shown as not reported). */
  actual?: string;
  /** What the task was dispatched with, when the log has it. */
  requested?: string;
  /** The dispatch asked for a different model than the session runs on. */
  differs: boolean;
  executor?: string;
}

export function modelRows(staff: StaffDetails | undefined): ModelRows {
  const actual = staff?.actualModel ? modelWithEffort(staff.actualModel, staff.actualEffort) : undefined;
  const requested = staff?.requestedModel ? modelWithEffort(staff.requestedModel, staff.requestedEffort) : undefined;
  return { actual, requested, differs: !!actual && !!requested && staff?.actualModel !== staff?.requestedModel, executor: staff?.executor };
}

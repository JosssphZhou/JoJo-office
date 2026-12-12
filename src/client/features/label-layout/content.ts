import type { WorkerInfo } from '../../../shared/protocol';
import { isDecisionId } from '../../../shared/castle';
import { shortLabel, taskPhrase, roleLabel, englishName, englishTask, englishTaskPhrase, ROLE_KEYS } from '../../../shared/worker-label';
import { getLanguage, tr, trf } from '../../i18n';

type Content = Pick<WorkerInfo, 'topic' | 'name' | 'nameSource' | 'status' | 'asking' | 'title' | 'headLabel' | 'task' | 'pr' | 'staff' | 'lost' | 'duty' | 'mainPane'> & Partial<Pick<WorkerInfo, 'id'>>;
/** An empty server name is intentional: do not resurrect a stale topic or numbered cache. */
export function labelCopy(w: Content) {
  const copy = getLanguage() === 'zh-CN' ? chineseCopy(w) : englishCopy(w);
  const name = w.id && isDecisionId(w.id) ? tr('Pending decisions') : copy.name;
  const task = copy.task;
  const status = tr(w.status === 'needs_input' ? 'Needs you' : w.status === 'working' ? 'Working' : w.status === 'done' ? 'Done' : w.status === 'starting' ? 'Getting ready' : w.status === 'idle' ? 'Standing by' : 'Gone offline');
  const sentence = task && w.status === 'needs_input' ? tr(w.asking === 'permission' ? 'Waiting for your permission' : 'Waiting for your answer') : task ?? '';
  return { name, status, sentence };
}
function chineseCopy(w: Content) {
  const raw = w.title || w.task?.name || w.topic || w.name;
  const name = w.headLabel ? (shortLabel(w.headLabel.name) || (w.headLabel.fixed && [...w.headLabel.name].length <= 8) ? w.headLabel.name : '')
    : [w.topic, w.name].find(shortLabel) ?? roleLabel(w.duty, w.name) ?? '';
  const task = w.headLabel ? taskPhrase(w.headLabel.task) : taskPhrase(w.task?.summary) ?? taskPhrase(raw);
  return { name, task };
}
/** Any other language also takes English names and tasks, translates role words, and drops the server's Chinese `处理X`. */
function englishCopy(w: Content) {
  if (w.mainPane) return { name: tr('Main chat'), task: englishTask(w.title) };
  const head = w.headLabel;
  const personalName = w.nameSource === 'workspace' ? undefined : w.name;
  const role = head && Object.hasOwn(ROLE_KEYS, head.name) ? head.name : roleLabel(w.duty, personalName);
  const own = head && (head.fixed ? [...head.name].length <= 8 : shortLabel(head.name) && !Object.hasOwn(ROLE_KEYS, head.name)) ? head.name : undefined;
  const name = own ?? englishName(w.name, w.nameSource) ?? englishName(w.topic) ?? (role ? tr(ROLE_KEYS[role]) : '');
  const made = head && head.task === `处理${head.name}`;
  const raw = w.title || w.task?.name || w.topic || personalName;
  const task = (head ? (made ? undefined : englishTaskPhrase(head.task)) : englishTaskPhrase(w.task?.summary) ?? englishTaskPhrase(raw)) ?? englishTask(raw);
  return { name, task };
}
/** Secondary facts stay in the focused card and staff panel, not separate drifting sprites. */
export function labelDetails(w: Content): string {
  const stage = w.staff?.stage;
  const pr = w.pr;
  return [
    w.duty === 'review' ? tr('Review') : w.duty === 'rework' ? tr('Reworking') : w.duty === 'dev' ? tr('Dev') : '',
    stage === 'returned' ? tr('Handed back') : stage === 'merged' ? tr('Merged') : stage === 'blocked' ? tr('Held up') : '',
    w.lost ? tr('Workspace is gone') : '',
    pr ? trf('PR {0} {1}', pr.number, tr(pr.checks === 'fail' ? 'Checks failing' : pr.state === 'merged' ? 'Merged' : pr.state === 'closed' ? 'PR closed' : pr.state === 'draft' ? 'Draft' : 'Awaiting merge')) : '',
  ].filter(Boolean).join('\n');
}

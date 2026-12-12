import { readFileSync } from 'node:fs';

/** Read each poll so removing a mark takes effect on the next input. */
export function automationMark(file: string, log: (line: string) => void) {
  let lastProblem = '';
  return (now: number): boolean => {
    let raw: string;
    try { raw = readFileSync(file, 'utf8'); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') { lastProblem = ''; return false; }
      if (lastProblem !== 'unreadable') log('agent-office: automation mark unreadable; using normal idle detection');
      lastProblem = 'unreadable';
      return false;
    }
    let reason = 'invalid';
    try {
      const mark = JSON.parse(raw);
      if (mark && typeof mark.pane === 'string' && mark.pane.trim() && Number.isSafeInteger(mark.started_at)
        && mark.started_at >= 0 && mark.started_at <= now) {
        if (now - mark.started_at <= 2 * 60 * 60 * 1000) { lastProblem = ''; return true; }
        reason = 'expired';
      }
    } catch { /* Malformed marks fall back to the existing presence rules. */ }
    const problem = `${reason}:${raw}`;
    if (problem !== lastProblem) log(`agent-office: automation mark ${reason}; using normal idle detection`);
    lastProblem = problem;
    return false;
  };
}

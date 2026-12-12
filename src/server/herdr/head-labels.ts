import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { shortLabel, taskPhrase, roleLabel } from '../../shared/worker-label.js';

interface Fallbacks { labels?: (string | undefined)[]; roles?: (string | undefined)[] }
/** Semantic rewriting is done by Namer; display fallbacks never invent numbered identities. */
export class HeadLabels {
  private names = new Map<string, { name: string; source: string }>();
  constructor(private file?: string) {
    try {
      const saved = JSON.parse(readFileSync(file!, 'utf8'));
      for (const [key, value] of Object.entries<any>(saved.names ?? {})) {
        if (shortLabel(value?.name) && typeof value.source === 'string') this.names.set(key, value);
      }
    } catch { /* First run; names will be saved when evidence is available. */ }
  }
  for(key: string, rewritten: string | undefined, source: string, fallback: Fallbacks = {}) {
    const subject = shortLabel(rewritten) ? rewritten : undefined;
    const name = subject ?? fallback.labels?.find(shortLabel) ?? (shortLabel(source) ? source : undefined) ?? roleLabel(...(fallback.roles ?? [])) ?? '';
    const had = this.names.get(key);
    if (!had || had.name !== name || had.source !== source) {
      this.names.set(key, { name, source });
      this.save();
    }
    // A label or role alone is not evidence of a task. Only a rewritten task subject can form a sentence.
    const task = taskPhrase(source) ?? (subject ? `处理${subject}` : '');
    return { name, task };
  }
  private save() {
    if (!this.file) return;
    try {
      mkdirSync(path.dirname(this.file), { recursive: true });
      writeFileSync(this.file, JSON.stringify({ names: Object.fromEntries(this.names) }), { mode: 0o600 });
    } catch { /* Keep the observer running if the cache is temporarily unwritable. */ }
  }
}

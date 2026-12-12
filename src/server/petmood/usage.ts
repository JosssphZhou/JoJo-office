import { readFileSync } from 'node:fs';
import path from 'node:path';
import { writePetFile } from './cache.js';

type Day = { answered: number; failed: number; priced: number; cost: number };

/** Daily successful answers, failed attempts and API-reported costs, independent of quiet decision logs. */
export class PetMoodUsage {
  private days: Record<string, Day> = {};
  private file?: string;

  constructor(dataDir?: string) {
    if (!dataDir) return;
    this.file = path.join(dataDir, 'petmood-usage.json');
    try {
      const saved = JSON.parse(readFileSync(this.file, 'utf8'));
      if (saved.version !== 1 || !saved.days || typeof saved.days !== 'object') return;
      for (const [date, day] of Object.entries(saved.days).slice(-31)) {
        const d = day as Day;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !d) continue;
        if (![d.answered, d.failed, d.priced].every((n) => Number.isSafeInteger(n) && n >= 0)
          || !Number.isFinite(d.cost) || d.cost < 0 || d.priced > d.answered) continue;
        this.days[date] = d;
      }
    } catch { /* Missing or damaged statistics: begin a new count. */ }
  }

  record(now: number, answered: boolean, cost?: number): void {
    const date = new Date(now).toISOString().slice(0, 10);
    const day = this.days[date] ??= { answered: 0, failed: 0, priced: 0, cost: 0 };
    if (answered) day.answered++;
    else day.failed++;
    if (answered && cost !== undefined && Number.isFinite(cost) && cost >= 0) {
      day.priced++;
      day.cost += cost;
    }
    for (const old of Object.keys(this.days).sort().slice(0, -31)) delete this.days[old];
    if (this.file) writePetFile(this.file, { version: 1, days: this.days });
  }
}

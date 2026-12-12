import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { CAT_ORDER_ACTS, DOG_ORDER_ACTS, PET_MOODS, PET_PLACES } from '../../shared/petmood.js';
import type { PetVerdict, Verdict } from './jev.js';

export const CACHE_MS = 30 * 60_000;
const LIMIT = 50;
type Entry = { verdict: Verdict; at: number };

/** A failed write leaves the previous file in place; persistence never stops the pets. */
export function writePetFile(file: string, value: unknown): void {
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    writeFileSync(temp, JSON.stringify(value) + '\n', { mode: 0o600, flag: 'wx' });
    renameSync(temp, file);
  } catch {
    // An unavailable disk is a memory-only cache.
  } finally {
    try { rmSync(temp, { force: true }); } catch { /* No temporary file, or disk unavailable. */ }
  }
}

function validPet(p: PetVerdict | undefined, acts: readonly string[]): boolean {
  return !!p && PET_MOODS.includes(p.mood) && acts.includes(p.act) && PET_PLACES.includes(p.place)
    && Number.isFinite(p.confidence) && p.confidence >= 0 && p.confidence <= 1
    && (p.runnerUp === undefined || PET_MOODS.includes(p.runnerUp));
}

function validEntry(e: Entry, now: number): boolean {
  return !!e && Number.isFinite(e.at) && e.at <= now && now - e.at < CACHE_MS
    && !!e.verdict && validPet(e.verdict.dog, DOG_ORDER_ACTS) && validPet(e.verdict.cat, CAT_ORDER_ACTS)
    && (e.verdict.cost === undefined || (Number.isFinite(e.verdict.cost) && e.verdict.cost >= 0));
}

/** One state-to-answer map; each participating floor keeps a restart copy. */
export class PetMoodCache {
  private entries = new Map<string, Entry>();
  private files = new Set<string>();
  private inFlight = new Map<string, Promise<Verdict>>();

  attach(dataDir: string | undefined, now: number): void {
    if (!dataDir) return;
    const file = path.join(dataDir, 'petmood-cache.json');
    if (this.files.has(file)) return;
    this.files.add(file);
    try {
      const saved = JSON.parse(readFileSync(file, 'utf8'));
      if (saved.version !== 1 || !Array.isArray(saved.entries)) throw new Error('invalid cache');
      for (const item of saved.entries.slice(-LIMIT)) {
        if (!Array.isArray(item) || item.length !== 2) continue;
        const [sig, entry] = item;
        if (typeof sig !== 'string' || !validEntry(entry, now)) continue;
        const existing = this.entries.get(sig);
        if (!existing || entry.at > existing.at) this.entries.set(sig, entry);
      }
    } catch { /* Missing or damaged cache: ask as usual. */ }
    this.prune(now);
    if (this.entries.size) writePetFile(file, { version: 1, entries: [...this.entries] });
  }

  get(sig: string, now: number): Entry | undefined {
    const entry = this.entries.get(sig);
    return entry && now - entry.at >= 0 && now - entry.at < CACHE_MS ? entry : undefined;
  }

  pending(sig: string): Promise<Verdict> | undefined {
    return this.inFlight.get(sig);
  }

  query(sig: string, ask: () => Promise<Verdict>, now: () => number): Promise<Verdict> {
    const promise = (async () => {
      const verdict = await ask();
      this.set(sig, { verdict, at: now() });
      return verdict;
    })().finally(() => this.inFlight.delete(sig));
    this.inFlight.set(sig, promise);
    return promise;
  }

  set(sig: string, entry: Entry): void {
    this.entries.delete(sig);
    this.entries.set(sig, entry);
    this.prune(entry.at);
    const saved = { version: 1, entries: [...this.entries] };
    for (const file of this.files) writePetFile(file, saved);
  }

  private prune(now: number): void {
    for (const [sig, entry] of this.entries) if (now - entry.at >= CACHE_MS) this.entries.delete(sig);
    while (this.entries.size > LIMIT) this.entries.delete(this.entries.keys().next().value!);
  }
}

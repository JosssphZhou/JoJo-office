// The lobby's coin jar and capsule machine (shared/gacha.ts): the office's coins, how many it has ever had, the
// prizes won and the changes already paid for, kept in its .agent-office/gacha.json so a restart keeps them and pays
// for nothing twice. What's on disk is checked as it's read, in case the file was broken or edited by hand: a broken
// one is an empty jar. Where the coins come from is gacha-coins.ts.
import { randomBytes, randomInt } from 'node:crypto';
import { readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { GACHA_PRICE, PRIZES, coinsShort, drawPrize, isPrize, type GachaView, type PrizeId, type Rarity } from '../shared/gacha.js';
import type { Ctx } from './office/context.js';

/** The most coins the jar keeps count of: more in the file is taken for a mistake. */
const MOST_COINS = 1_000_000;
/** How many paid changes are remembered, the newest: far more than the merge watch ever sees again (its last ten per repository). */
const PAID_KEPT = 5000;
/** A GitHub repository, `owner/name`. */
export const REPO = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}\/[A-Za-z0-9_.-]{1,100}$/;
/**
 * What a paid change is remembered by: a merged pull request (`owner/name#number`) or a landing's commit on main
 * (`land:<sha>`), and the branch each came from (`pr@owner/name@branch`, `land@owner/name@branch`).
 */
const KEY = /^(?:[A-Za-z0-9][A-Za-z0-9_.-]{0,99}\/[A-Za-z0-9_.-]{1,100}#\d{1,9}|land:[0-9a-f]{7,64}|(?:pr|land)@[A-Za-z0-9][A-Za-z0-9_.-]{0,99}\/[A-Za-z0-9_.-]{1,100}@[^\s\u0000-\u001f\u007f]{1,200})$/;

export type Draw = { prize: PrizeId; rarity: Rarity } | { error: 'short'; short: number } | { error: 'empty' };

/** A landing that went live, as scripts/land.py logs it: the commit it put on main, its branch, and its GitHub repository. */
export interface Landing {
  commit: string;
  branch: string;
  repo?: string;
  title?: string;
  at?: number;
}

const COMMIT = /^[0-9a-f]{7,64}$/;
const BRANCH = /^[^\s\u0000-\u001f\u007f]{1,200}$/;

/** A line of the landing log as a landing, or null for a line that isn't one. */
export function parseLanding(line: string): Landing | null {
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object') return null;
  const { commit, branch, repo, title, at } = raw as Record<string, unknown>;
  if (typeof commit !== 'string' || !COMMIT.test(commit) || typeof branch !== 'string' || !BRANCH.test(branch)) return null;
  return {
    commit, branch,
    ...(typeof repo === 'string' && REPO.test(repo) ? { repo } : {}),
    ...(typeof title === 'string' && title.trim() ? { title } : {}),
    ...(typeof at === 'string' && Number.isFinite(Date.parse(at)) ? { at: Date.parse(at) } : {}),
  };
}

export class CoinBank {
  private coins = 0;
  /** Every coin the jar has had, spent or not: the jar's size goes by it (shared/gacha.ts JAR_SIZES). */
  private earned = 0;
  private readonly won = new Set<PrizeId>();
  /** What's been paid for, oldest first (see KEY), and the same as a set. */
  private paid: string[] = [];
  private readonly paidSet = new Set<string>();
  /** How many lines of the landing log have been looked at: undefined until the log is first read. */
  private landedLines: number | undefined;
  private readonly file: string;

  constructor(dataDir: string) {
    this.file = path.join(dataDir, 'gacha.json');
    this.load();
  }

  /** The coins in the jar, how many it has ever had and the prizes won, as everyone is shown them. */
  view(): GachaView {
    return { coins: this.coins, earned: this.earned, won: [...this.won] };
  }

  /** The prizes won, for the dressing room's check (shared/gacha.ts wonLook). */
  get wonSet(): ReadonlySet<string> {
    return this.won;
  }

  /**
   * A coin for the change known by `id` (a pull request's `owner/name#number`, a landing's `land:<sha>`), unless it was
   * paid for already, or `cross` was: the same branch paid for the other way (see KEY). `branch` is remembered with it,
   * for the other way to find. True when the coin went in.
   */
  hasPaid(key: string): boolean { return KEY.test(key) && this.paidSet.has(key); }

  pay(id: string, branch?: string, cross?: string): boolean {
    if (!KEY.test(id) || this.paidSet.has(id) || (cross && this.paidSet.has(cross))) return false;
    this.remember(id);
    if (branch && KEY.test(branch) && !this.paidSet.has(branch)) this.remember(branch);
    this.coins = Math.min(MOST_COINS, this.coins + 1);
    this.earned = Math.min(MOST_COINS, this.earned + 1);
    this.save();
    return true;
  }

  /**
   * The landing log's whole lines as they are now (gacha-coins.ts): a coin for each line after the ones looked at
   * before, unless its commit, or its branch's pull request, was paid for already; `paid` told of each. The log only
   * grows, so the lines looked at are counted; one that got shorter was started again, and is looked at from its
   * first line. The first time it's read, what's in it is history. How many coins went in.
   */
  landed(lines: readonly string[], paid: () => void = () => {}): number {
    if (this.landedLines === undefined || lines.length < this.landedLines) {
      const first = this.landedLines === undefined;
      this.landedLines = first ? lines.length : 0;
      if (first) {
        this.save();
        return 0;
      }
    }
    let coins = 0;
    for (const line of lines.slice(this.landedLines)) {
      const l = parseLanding(line);
      if (!l) continue;
      const branch = l.repo ? `${l.repo}@${l.branch}` : undefined;
      if (this.pay(`land:${l.commit}`, branch && `land@${branch}`, branch && `pr@${branch}`)) {
        coins++;
        paid();
      }
    }
    if (lines.length !== this.landedLines) {
      this.landedLines = lines.length;
      this.save();
    }
    return coins;
  }

  /** A draw: the prize, with GACHA_PRICE coins taken out of the jar; or why not, with the jar as it was. */
  draw(roll: (n: number) => number = randomInt): Draw {
    const prize = drawPrize(this.won, roll);
    if (!prize) return { error: 'empty' };
    const short = coinsShort(this.coins);
    if (short) return { error: 'short', short };
    this.coins -= GACHA_PRICE;
    this.won.add(prize);
    this.save();
    return { prize, rarity: PRIZES[prize] };
  }

  private remember(key: string) {
    this.paid.push(key);
    this.paidSet.add(key);
    while (this.paid.length > PAID_KEPT) this.paidSet.delete(this.paid.shift()!);
  }

  private load() {
    let saved: unknown;
    try {
      saved = JSON.parse(readFileSync(this.file, 'utf8'));
    } catch {
      return; // none yet, or a broken file: an empty jar
    }
    if (!saved || typeof saved !== 'object') return;
    const { coins, earned, won, paid, landedLines } = saved as Record<string, unknown>;
    const count = (n: unknown) => (Number.isSafeInteger(n) && (n as number) > 0 ? Math.min(MOST_COINS, n as number) : 0);
    this.coins = count(coins);
    // Never fewer than are in the jar now.
    this.earned = Math.max(count(earned), this.coins);
    if (Array.isArray(won)) for (const id of won) if (isPrize(id)) this.won.add(id);
    if (Array.isArray(paid)) for (const key of paid.slice(-PAID_KEPT)) if (typeof key === 'string' && KEY.test(key) && !this.paidSet.has(key)) this.remember(key);
    if (Number.isSafeInteger(landedLines) && (landedLines as number) >= 0) this.landedLines = landedLines as number;
  }

  /** Written whole and then moved into place, so a crash halfway leaves the last good file. */
  private save() {
    const tmp = `${this.file}.${randomBytes(4).toString('hex')}.tmp`;
    try {
      const landed = this.landedLines === undefined ? {} : { landedLines: this.landedLines };
      writeFileSync(tmp, JSON.stringify({ coins: this.coins, earned: this.earned, won: [...this.won], paid: this.paid, ...landed }, null, 1), { mode: 0o600 });
      renameSync(tmp, this.file);
    } catch {
      // disk issues shouldn't take the office down
      try {
        unlinkSync(tmp);
      } catch {
        // never written
      }
    }
  }
}

const banks = new WeakMap<Ctx, CoinBank>();
/** The office's coin bank, made the first time it's wanted. */
export function gachaOf(ctx: Ctx): CoinBank {
  let bank = banks.get(ctx);
  if (!bank) banks.set(ctx, (bank = new CoinBank(ctx.cfg.dataDir)));
  return bank;
}

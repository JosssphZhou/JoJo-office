// The jar is fed by the single deployment-log reader and by the merge ceremony.
import type { ServerMsg } from '../shared/protocol.js';
import { gachaOf } from './gacha.js';
import type { Landings } from './landings.js';
import type { Ctx } from './office/context.js';

export interface Coins {
  landed(lines: readonly string[]): void;
  mergedBranch(repo: string, branch: string): boolean;
  merged(msg: ServerMsg): void;
}

export function startCoins(ctx: Ctx, landings: Landings): Coins {
  const bank = gachaOf(ctx);
  const drop = () => ctx.broadcast({ t: 'gacha.coins', ...bank.view(), dropped: true });
  bank.landed(landings.lines());
  return {
    landed: (lines) => { bank.landed(lines, drop); },
    mergedBranch: (repo, branch) => bank.hasPaid(`pr@${repo}@${branch}`),
    merged(msg) {
      if (msg.t !== 'merge.celebrate' || msg.number === undefined) return;
      const branch = `${msg.repo}@${msg.branch}`;
      if (bank.pay(`${msg.repo}#${msg.number}`, `pr@${branch}`, `land@${branch}`)) drop();
    },
  };
}

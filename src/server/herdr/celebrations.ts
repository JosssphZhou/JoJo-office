// One landing-log reader feeds the jar, the celebration and the wall. Both routes share a branch gate.
import type { ServerMsg } from '../../shared/protocol.js';
import { parseLanding } from '../gacha.js';
import { startCoins } from '../gacha-coins.js';
import { startLandings } from '../landings.js';
import type { Ctx } from '../office/context.js';
import { startCeremony } from './ceremony.js';
import { startHonorWall } from './honor-wall.js';
import { bannerTitle, matchWorker } from './mergematch.js';
import { mergeGong, type MergeGongWhere } from './merge-gong.js';

/** How long after the office starts a landing waits before it's celebrated (ms): the open pages' reload after an upgrade. */
const SETTLE_MS = 20_000;

export function startCelebrations(ctx: Ctx, where: MergeGongWhere, worker: Parameters<typeof startHonorWall>[1]['worker'], owl: { heard(msg: ServerMsg): void }) {
  const startedAt = Date.now();
  const branches = new Map<string, Set<'pr' | 'land'>>();
  const seen = new Set<string>();
  const ring = mergeGong(where, (id, msg) => { const floor = ctx.floors.get(id); if (floor) ctx.toFloor(floor, msg); });
  let coins: ReturnType<typeof startCoins>;
  let honor: ReturnType<typeof startHonorWall>;
  let ceremony: ReturnType<typeof startCeremony>;
  const announce = (msg: ServerMsg) => {
    if (msg.t === 'merge.celebrate') {
      const branch = `${msg.repo.toLowerCase()}@${msg.branch}`;
      const kind = msg.commit ? 'land' : 'pr';
      const id = msg.commit ? `land:${msg.commit}` : `${msg.repo}#${msg.number}`;
      if (seen.has(id) || branches.get(branch)?.has(kind === 'land' ? 'pr' : 'land')) return;
      seen.add(id);
      const kinds = branches.get(branch) ?? new Set<'pr' | 'land'>();
      kinds.add(kind);
      branches.set(branch, kinds);
    }
    ctx.broadcast(msg);
    owl.heard(msg);
    ring(msg);
    honor.heard(msg);
    coins.merged(msg);
  };
  // A landing restarts the office, and every open page reconnects, sees the new version and reloads (client/ui/upgrade.ts):
  // a landing heard in the first seconds after the start would celebrate on pages on their way out. It waits for them.
  const settle = startedAt + Number(process.env.AGENT_OFFICE_LANDING_SETTLE_MS ?? SETTLE_MS);
  const held = new Set<NodeJS.Timeout>();
  const landings = startLandings(ctx, (fresh, all) => {
    const wait = settle - Date.now();
    if (wait <= 0) return celebrate(fresh, all);
    const timer = setTimeout(() => { held.delete(timer); celebrate(fresh, all); }, wait);
    timer.unref();
    held.add(timer);
  });
  function celebrate(fresh: readonly string[], all: readonly string[]) {
    const candidates = fresh.map(parseLanding).filter((l) => l?.repo && !coins.mergedBranch(l.repo, l.branch));
    coins.landed(all);
    for (const l of candidates) {
      if (!l?.repo) continue;
      announce({ t: 'merge.celebrate', repo: l.repo, branch: l.branch, commit: l.commit,
        title: bannerTitle(l.title || l.branch) || l.branch,
        workerId: matchWorker(l.branch, l.repo, ceremony.workers()), mergedAt: l.at ?? Date.now() });
    }
  }
  coins = startCoins(ctx, landings);
  // Old landings are not replayed, but a PR announced later for their branch must not celebrate again.
  for (const line of landings.lines()) {
    const l = parseLanding(line);
    if (l?.repo) branches.set(`${l.repo.toLowerCase()}@${l.branch}`, new Set(['land']));
  }
  ceremony = startCeremony({ broadcast: announce });
  honor = startHonorWall(ctx, { workers: ceremony.workers, worker, landings });
  return { ceremony, honor, stop: () => { for (const timer of held) clearTimeout(timer); ceremony.stop(); honor.stop(); landings.stop(); } };
}

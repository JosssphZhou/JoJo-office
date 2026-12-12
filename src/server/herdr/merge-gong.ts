// The gong for a merge seen by the herdr source. The ceremony (herdr/ceremony.ts) tells every browser a pull
// request merged, for the banner and the firework; the gong, the confetti rain and the dance party are the
// `gong` message (why 'merged'), sent to one floor: the merging employee's, or with no employee recognised,
// the project floor of the repository it merged into. A herdr floor's folder is an empty stand-in, so the
// floor's own merge watch (floor.ts, github.ts) never sees these merges.

import type { ServerMsg } from '../../shared/protocol.js';
import type { ProjectFloor } from './projects.js';

export interface MergeGongWhere {
  /** The floor an employee works on, if he's still here. */
  workerFloor(workerId: string): string | undefined;
  /** The project floors as the last poll grouped the panes. */
  projects(): Iterable<ProjectFloor>;
}

/** The project floor of `repo` (`owner/name`): the one its project table line names, else the one whose checkout has its name. */
export function repoFloor(repo: string, projects: Iterable<ProjectFloor>): string | undefined {
  const list = [...projects];
  const want = repo.toLowerCase();
  const name = want.split('/').pop();
  return (list.find((f) => f.github?.toLowerCase() === want) ?? list.find((f) => f.repo?.toLowerCase() === name))?.id;
}

/** Hears what the ceremony says; on a merge, rings the gong on its floor, once per pull request. */
export function mergeGong(where: MergeGongWhere, send: (floorId: string, msg: ServerMsg) => void): (msg: ServerMsg) => void {
  const rang = new Set<string>();
  return (msg) => {
    if (msg.t !== 'merge.celebrate') return;
    const key = msg.commit ? `land:${msg.commit}` : `${msg.repo.toLowerCase()}#${msg.number}`;
    if (rang.has(key)) return;
    const floorId = (msg.workerId && where.workerFloor(msg.workerId)) || repoFloor(msg.repo, where.projects());
    if (!floorId) return;
    rang.add(key);
    send(floorId, { t: 'gong', why: 'merged', ...(msg.number === undefined ? {} : { pr: msg.number }) });
  };
}

// Merges and test runs, as the herdr source (server/herdr/ceremony.ts) tells the office: a pull request just
// merged (a banner over the building, a firework over the one who did it), and whether an agent's last test
// run passed (the red cross and the smoke off its laptop, see client/features/fireworks).

/** A pull request merged into the main line. */
export interface MergeCelebration {
  /** `owner/name` on GitHub. */
  repo: string;
  /** A direct deployment has a commit instead of a PR number. */
  number?: number;
  commit?: string;
  /** The cleaned title on the banner. */
  title: string;
  /** The branch that was merged. */
  branch: string;
  url?: string;
  /** The herdr agent whose worktree or name matches the branch, when exactly one does; with none, only the banner flies. */
  workerId?: string;
  /** When it merged (ms since the epoch). */
  mergedAt: number;
}

/** What an agent's last test run said. Sent when it changes, and now and then for as long as it is red, so a page that opens late still sees it. */
export interface TestState {
  workerId: string;
  state: 'failed' | 'passed';
  /** The summary line it was read from, e.g. "Tests  2 failed | 5 passed (7)". */
  summary: string;
}

export type CelebrationsServerMsg = ({ t: 'merge.celebrate' } & MergeCelebration) | ({ t: 'tests.state' } & TestState);

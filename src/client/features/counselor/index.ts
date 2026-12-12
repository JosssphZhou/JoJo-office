// The counselor in the lobby: off unless AGENT_OFFICE_COUNSELOR is set (see shared/features.ts), and never
// in the visitor office. Off, nothing of her is even downloaded: the rest of her (counselor.ts and what it
// builds her from) is a chunk of its own, fetched here only when she's on.
import type { Ctx } from '../../core/context';
import type { Parts } from '../../core/parts';
import { features } from '../../core/features';

export interface CounselorDeps {
  /** Walks you over to somewhere and does something there (see features/walking): up to the visitor's chair. */
  walkThen: Parts['walking']['walkThen'];
}

export function installCounselor(ctx: Ctx, deps: CounselorDeps) {
  if (!features.counselor) return;
  void import('./counselor')
    .then((m) => m.startCounselor(ctx, deps))
    .catch((err: unknown) => console.error("The counselor didn't load", err));
}

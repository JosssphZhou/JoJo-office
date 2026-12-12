/** Boss-only work, already ordered: the owl first, then oldest decisions. */
export type BossItem =
  | { kind: 'owl'; since: number }
  | { kind: 'decision'; project: string; task: string; since: number; file: string };

/** On the wire, `file` is an opaque document id, never a local path. */
export interface BossQueue { items: BossItem[] }

export type BossQueueClientMsg = { t: 'boss.decision.open'; id: string };
export type BossQueueServerMsg =
  | { t: 'boss.queue'; queue: BossQueue }
  | { t: 'boss.decision.doc'; id: string; title: string; body: string }
  | { t: 'manager.attend'; manager: string; worker: string; active: boolean };

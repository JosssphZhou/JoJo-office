// Who to answer first when several workers on a floor have their hands up (see server/waiting-first/):
// the one the model is sure of gets a badge over its head, and N goes to it first.

export type WaitingFirstServerMsg =
  /** The floor's pick changed: a worker's id, or null for none. Sent to everyone on that floor. */
  { t: 'waiting.first'; floorId: string; workerId: string | null };

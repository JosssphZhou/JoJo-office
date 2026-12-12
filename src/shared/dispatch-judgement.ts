/** Read-only, bounded facts from a dispatch decision; no previews, paths, costs or credentials. */
export interface DispatchAssignment {
  model: string;
  executor?: string;
  effort?: string;
}

export interface DispatchOption extends DispatchAssignment {
  key: string;
  description: string;
  probability?: number;
}

export interface DispatchJudgementSummary {
  id: string;
  ts: number;
  title: string;
  choice: string;
  confidence: number;
  uncertain: boolean;
  runnerUp?: string;
  actual?: DispatchAssignment;
  overridden: boolean;
}

export interface DispatchJudgement extends DispatchJudgementSummary {
  question: string;
  options: DispatchOption[];
}

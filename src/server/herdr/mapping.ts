import { createHash } from 'node:crypto';
import type { AgentProvider, WorkerStatus } from '../../shared/protocol.js';

export interface HerdrAgent {
  name?: string;
  /** The Chinese name a task was dispatched with (a dispatcher sets it): shown as is. */
  display_agent?: string;
  /** The session's id (Claude, Codex) or the path of its log (pi). herdr reports no model or effort with it. */
  agent_session?: { value?: string; kind?: string };
  cwd?: string;
  foreground_cwd?: string;
  tab_id?: string;
  /** The pane the boss's keyboard is in: herdr marks one pane in all. */
  focused?: boolean;
  state_change_seq?: number;
  agent?: string;
  agent_status?: string;
  terminal_title_stripped?: string;
  workspace_id: string;
  pane_id: string;
}
export interface HerdrWorkspace { workspace_id: string; label: string }
export const statusOf = (s: string | undefined): WorkerStatus => s === 'working' ? 'working' : s === 'blocked' ? 'needs_input' : s === 'done' ? 'done' : 'idle';
export const floorIdOf = (id: string) => 'herdr-ws-' + id.toLowerCase().replace(/[^a-z0-9-]+/g, '-');
export const idOf = (a: HerdrAgent) => 'h-' + (a.name || a.pane_id).toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 40);
export const collisionId = (a: HerdrAgent) => idOf(a).slice(0, 30) + '-' + createHash('sha256').update(a.pane_id).digest('hex').slice(0, 10);
export const providerOf = (a: HerdrAgent): AgentProvider => a.agent === 'claude' || a.agent === 'codex' || a.agent === 'pi' || a.agent === 'grok' ? a.agent : 'custom';

/** A failed command is not an empty office: reject malformed envelopes without removing anyone. */
export function parseLists(agentsOut: string, spacesOut: string): { agents: HerdrAgent[]; workspaces: HerdrWorkspace[] } {
  const agents = JSON.parse(agentsOut)?.result?.agents;
  const workspaces = JSON.parse(spacesOut)?.result?.workspaces;
  if (!Array.isArray(agents) || !Array.isArray(workspaces)) throw new Error('Invalid herdr list response');
  const string = (v: unknown) => typeof v === 'string' && v.length > 0;
  if (agents.some(a => !a || !string(a.pane_id) || !string(a.workspace_id)) || workspaces.some(w => !w || !string(w.workspace_id) || typeof w.label !== 'string')) throw new Error('Invalid herdr entry');
  const optionalFields = ['name', 'display_agent', 'agent', 'agent_status', 'terminal_title_stripped', 'cwd', 'foreground_cwd', 'tab_id'];
  if (agents.some(a => optionalFields.some(k => a[k] !== undefined && typeof a[k] !== 'string'))) throw new Error('Invalid herdr agent fields');
  if (new Set(agents.map(a => a.pane_id)).size !== agents.length) throw new Error('Duplicate herdr pane');
  return { agents, workspaces };
}

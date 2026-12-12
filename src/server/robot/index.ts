import { randomUUID } from 'node:crypto';
import { cleanRobotText, MAX_ROBOT_TEXT, type RobotReply, type RobotState } from '../../shared/robot.js';
import type { Ctx } from '../office/context.js';
import { RobotStatus } from './status.js';
import { sayToGateway, sendToBot } from './transport.js';

/** Replies remain in memory for ten minutes, scoped to the requesting session. Nothing is broadcast or persisted. */
export class RobotCorner {
  private statusSource: RobotStatus;
  private replies = new Map<string, { owner: string; text: string; at: number }>();
  private sending = false;
  private speaking = false;
  constructor(private env: Readonly<NodeJS.ProcessEnv>) { this.statusSource = new RobotStatus(env.AGENT_OFFICE_ROBOT_STATUS_URL); }
  status(): Promise<RobotState> { return this.statusSource.get(); }
  private async online() { const s = await this.statusSource.get(true); return s.gateway && s.device.connected; }
  async send(raw: unknown, owner: string): Promise<RobotReply> {
    const text = cleanRobotText(raw);
    if (!text) return { ok: false, error: 'empty' };
    if (Array.from(text).length > MAX_ROBOT_TEXT) return { ok: false, error: 'long' };
    if (this.sending) return { ok: false, error: 'busy' };
    this.sending = true;
    try {
      if (!await this.online()) return { ok: false, error: 'offline' };
      if (!this.env.AGENT_OFFICE_ROBOT_SEND_URL || !this.env.AGENT_OFFICE_ROBOT_BOT?.trim()) return { ok: false, error: 'unavailable' };
      const reply = await sendToBot(this.env.AGENT_OFFICE_ROBOT_SEND_URL, this.env.AGENT_OFFICE_ROBOT_BOT.trim(), text);
      for (const [id, r] of this.replies) if (Date.now() - r.at > 600_000) this.replies.delete(id);
      while (this.replies.size >= 32) this.replies.delete(this.replies.keys().next().value!);
      const replyId = randomUUID();
      this.replies.set(replyId, { owner, text: reply, at: Date.now() });
      return { ok: true, text: reply, replyId };
    } catch { return { ok: false, error: 'failed' }; }
    finally { this.sending = false; }
  }
  async say(replyId: unknown, owner: string): Promise<RobotReply> {
    const reply = typeof replyId === 'string' ? this.replies.get(replyId) : undefined;
    if (!reply || reply.owner !== owner || Date.now() - reply.at > 600_000) return { ok: false, error: 'expired' };
    if (this.speaking) return { ok: false, error: 'busy' };
    this.speaking = true;
    try {
      if (!await this.online()) return { ok: false, error: 'offline' };
      if (!this.env.AGENT_OFFICE_ROBOT_SAY_URL) return { ok: false, error: 'unavailable' };
      await sayToGateway(this.env.AGENT_OFFICE_ROBOT_SAY_URL, reply.text);
      return { ok: true };
    } catch { return { ok: false, error: 'failed' }; }
    finally { this.speaking = false; }
  }
}

const corners = new WeakMap<Ctx, RobotCorner>();
export function robotOf(ctx: Ctx): RobotCorner {
  let corner = corners.get(ctx);
  if (!corner) corners.set(ctx, corner = new RobotCorner({ ...process.env }));
  return corner;
}

// The letter slot on the dispatcher machine (shared/mailbox.ts): one POST that types the boss's letter into
// the main conversation's pane. It is the office's only way to write to a pane that isn't a staff card's, so
// it takes a letter only from a page of this office on this machine: the herdr observer's own check
// (herdr/mode.ts) plus an Origin that must be there and be this office, and a JSON body. Which pane it goes
// to is the server's to say (herdr/mailbox.ts); the page only says which floor the owl fetches it from.
// Off unless AGENT_OFFICE_MAILBOX=1 (features.mailbox): the visitor office never has the route at all.
import type http from 'node:http';
import { MAILBOX_PATH, MAX_LETTER, type MailboxReply } from '../../../shared/mailbox.js';
import { ANY_FLOOR } from '../../../shared/protocol/owl.js';
import { herdrSource } from '../../herdr.js';
import { isHerdr, localObserver } from '../../herdr/mode.js';
import type { Config } from '../../config.js';
import type { Ctx } from '../../office/context.js';
import { send } from '../util.js';
import { readLetterBody } from '../mailbox-body.js';
import type { Route } from '../router.js';

/** A page of this office on this machine, posting JSON: what the letter slot takes, and nothing else. */
export function fromOfficePage(req: http.IncomingMessage, cfg: Config): boolean {
  if (!localObserver(req, cfg)) return false;
  // Browsers send Origin with every POST; one without it is not a page of this office.
  if (req.headers.origin !== `http://${req.headers.host}`) return false;
  const site = req.headers['sec-fetch-site'];
  if (site !== undefined && site !== 'same-origin') return false;
  return (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase() === 'application/json';
}

const STATUS: Record<NonNullable<MailboxReply['error']>, number> = { empty: 400, long: 413, nomain: 409, failed: 502, refused: 403 };

const answer = (res: http.ServerResponse, reply: MailboxReply) => send(res, reply.ok ? 200 : STATUS[reply.error ?? 'failed'], reply);

export const mailboxRoute: Route = {
  method: 'POST',
  path: MAILBOX_PATH,
  // The local-page guard is the authentication for this route, including on a native server.
  auth: 'public',
  async handle(ctx: Ctx, { req, res }) {
    if (!isHerdr(ctx.cfg) || !fromOfficePage(req, ctx.cfg)) return answer(res, { ok: false, error: 'refused' });
    let raw: string;
    try {
      // Room for the longest letter in any script, and no more.
      raw = await readLetterBody(req, MAX_LETTER * 4 + 1024);
    } catch {
      return answer(res, { ok: false, error: 'long' });
    }
    let body: { text?: unknown; floor?: unknown };
    try {
      body = JSON.parse(raw);
    } catch {
      return answer(res, { ok: false, error: 'empty' });
    }
    const floor = typeof body?.floor === 'string' && ctx.floors.has(body.floor) ? body.floor : ANY_FLOOR;
    answer(res, await herdrSource(ctx).post(body?.text, floor));
  },
};

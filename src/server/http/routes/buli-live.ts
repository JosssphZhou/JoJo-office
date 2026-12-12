import { BULI_LIVE_PATH } from '../../../shared/buli-live.js';
import { channelOf, comeToBoss } from '../../buli-voice/channel.js';
import { buliOwner } from '../../buli-voice/owner.js';
import { geminiKey, mintBuliLiveToken } from '../../buli-live/token.js';
import { readLetterBody } from '../mailbox-body.js';
import { send } from '../util.js';
import type { Route } from '../router.js';

/** The boss's page asks for a Gemini Live token once Buli has heard its name (`token`), and has it run over when the
 * model calls for it (`come`). Both only for the page whose call woke it, while it is still listening. */
export const buliLiveRoute: Route = {
  method: 'POST', path: BULI_LIVE_PATH, auth: 'session',
  async handle(ctx, { req, res, session }) {
    const owner = buliOwner(ctx, req, session);
    if (!owner) return send(res, 403, { ready: false });
    let body;
    try { body = JSON.parse(await readLetterBody(req, 4096)); }
    catch { return send(res, 413, { ready: false }); }
    const c = owner.client(body?.peer);
    if (!c) return send(res, 403, { ready: false });
    const key = geminiKey();
    // No key on this machine is not an error: the page talks the old way.
    if (body.action === 'token' && !key) return send(res, 200, { ready: false, configured: false });
    const ch = channelOf(ctx);
    const now = Date.now();
    if (ch.peer !== c.id || ch.floor !== c.peer.floor || ch.expires < now || ch.activeUntil < now) return send(res, 409, { ready: false });
    if (body.action === 'come') return send(res, 200, { came: comeToBoss(ctx, c) });
    if (body.action !== 'token' || !key) return send(res, 400, { ready: false });
    try { return send(res, 200, { ready: true, token: await mintBuliLiveToken(key) }); }
    catch { return send(res, 502, { ready: false }); }
  },
};

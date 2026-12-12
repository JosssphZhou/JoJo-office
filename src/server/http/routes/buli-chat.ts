import { BULI_ASLEEP, BULI_CHAT_PATH } from '../../../shared/buli-chat.js';
import { chatWithBuli } from '../../buli-chat/index.js';
import { localObserver, localRequest } from '../../herdr/mode.js';
import { readLetterBody } from '../mailbox-body.js';
import { send } from '../util.js';
import type { Route } from '../router.js';

export const buliChatRoute: Route = {
  method: 'POST', path: BULI_CHAT_PATH, auth: 'session',
  async handle(ctx, { req, res, session }) {
    const owner = localObserver(req, ctx.cfg) || (localRequest(req, ctx.cfg) && ctx.meOf(session.account?.id).admin);
    if (!owner) return send(res, 200, BULI_ASLEEP);
    let body: unknown;
    try { body = JSON.parse(await readLetterBody(req, 64 * 1024)); }
    catch { return send(res, 200, BULI_ASLEEP); }
    send(res, 200, await chatWithBuli(body));
  },
};

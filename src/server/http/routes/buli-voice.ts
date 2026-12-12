import { BULI_VOICE_PATH, BULI_VOICE_IDLE_MS } from '../../../shared/buli-voice.js';
import { channelOf, closeChannel, hear } from '../../buli-voice/channel.js';
import { buliOwner } from '../../buli-voice/owner.js';
import { readLetterBody } from '../mailbox-body.js';
import { send } from '../util.js';
import type { Route } from '../router.js';

export const buliVoiceRoute: Route = {
  method: 'POST', path: BULI_VOICE_PATH, auth: 'session',
  async handle(ctx, { req, res, session }) {
    const owner = buliOwner(ctx, req, session);
    if (!owner) return send(res,403,{ready:false});
    let body;
    try { body = JSON.parse(await readLetterBody(req, 650_000)); }
    catch { return send(res,413,{ready:false}); }
    const c = owner.client(body?.peer);
    if (!c) return send(res,403,{ready:false});
    const ch = channelOf(ctx);
    if (body.action === 'close') { closeChannel(ctx,c.id); return send(res,200,{ready:false}); }
    if (body.action === 'open') {
      if (ch.peer && ch.peer !== c.id && ch.expires > Date.now()) return send(res,409,{ready:false});
      try {
        await ch.recognizer.open();
        ch.peer = c.id; ch.floor = c.peer.floor; ch.activeUntil = 0; ch.expires = Date.now()+30_000;
        return send(res,200,{ready:true});
      // No models on this machine is not an error: the page just stays quiet and asks again later.
      } catch { return send(res,200,{ready:false}); }
    }
    if (body.action === 'keep') {
      if (ch.peer !== c.id || ch.floor !== c.peer.floor || ch.expires < Date.now()) return send(res,409,{ready:false});
      ch.expires = Date.now()+30_000;
      if (body.listening === true && ch.activeUntil > 0) ch.activeUntil = Date.now()+BULI_VOICE_IDLE_MS;
      await ch.recognizer.open().catch(()=>{});
      return send(res,200,{ready:true});
    }
    if (body.action !== 'audio' || typeof body.pcm !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(body.pcm) || body.pcm.length < 6400 || body.pcm.length > 640000 || Buffer.from(body.pcm,'base64').length % 2) return send(res,400,{ready:false});
    try {
      const result = await hear(ctx,c,body.pcm);
      return send(res,result ? 200 : 409,result ?? {ready:false});
    } catch { return send(res,503,{ready:false}); }
  },
};

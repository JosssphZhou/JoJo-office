// The lobby's reception desk (shared/reception.ts): the bell anyone on the floor hears, and the guestbook whose
// newest notes go up on the board behind the desk. Only from someone in the lobby; a LAN visitor's go through
// the same checks, and are marked as theirs.
import { NOTE_EVERY_MS, RECEPTION_FLOOR, RING_EVERY_MS, cleanNote, noteName, noteProblem } from '../../../shared/reception.js';
import type { ReceptionClientMsg } from '../../../shared/protocol.js';
import type { Ctx } from '../../office/context.js';
import { throttle, type Client } from '../../office/client.js';
import { guestbookOf } from '../../reception.js';
import type { HandlerMap, ViewPieces } from './types.js';

/** The lobby, when `c` is in it: the desk stands nowhere else. */
const lobbyOf = (ctx: Ctx, c: Client) => {
  const floor = ctx.floorOf(c);
  return floor?.id === RECEPTION_FLOOR ? floor : undefined;
};

/** The notes on the board, for someone arriving in the lobby. */
export const receptionView: ViewPieces['reception'] = (ctx, floor) => (floor?.id === RECEPTION_FLOOR ? { notes: guestbookOf(ctx).latest() } : undefined);

export const receptionHandlers = {
  'reception.ring'(ctx, c) {
    const lobby = lobbyOf(ctx, c);
    if (!lobby || !throttle(c, 'reception.ring', RING_EVERY_MS)) return;
    ctx.toFloor(lobby, { t: 'reception.rang', by: noteName(c.peer.name) });
  },
  'reception.sign'(ctx, c, msg) {
    const lobby = lobbyOf(ctx, c);
    if (!lobby) return;
    // Who wrote it is the name this connection goes by in the office: nothing in the message says.
    const problem = noteProblem(cleanNote(msg.text));
    if (problem) return ctx.warn(c, problem === 'long' ? 'That note is too long' : 'Write something first');
    if (!throttle(c, 'reception.sign', NOTE_EVERY_MS)) return ctx.warn(c, 'Wait a moment before writing again');
    const book = guestbookOf(ctx);
    const note = book.add(c.peer.name, msg.text, c.lanVisitor === true);
    if ('error' in note) return;
    ctx.toFloor(lobby, { t: 'reception.notes', notes: book.latest() });
  },
} satisfies HandlerMap<ReceptionClientMsg>;

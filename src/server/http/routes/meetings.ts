// The meeting room while the office watches herdr (see server/herdr/meeting-room.ts): the reviews under
// way, the text of a review's files, and the grilling panes at the meeting tables (server/herdr/grill-room.ts). Read-only, and not under /api/, which the herdr observer shuts
// (see herdr/policy.ts). The page names a file by the token the room gave with it, never by a path.
import type { RoomDocReply } from '../../../shared/meeting-room.js';
import { meetingRoomOf } from '../../herdr/meeting-room.js';
import { grillRoomOf } from '../../herdr/grill-room.js';
import { send } from '../util.js';
import type { Route } from '../router.js';

const STATUS = { missing: 404, unavailable: 403, stale: 409 } as const;

export const meetingRoutes = {
  room: {
    method: 'GET',
    path: '/meetings/room',
    auth: 'session',
    handle(ctx, { res, url }) {
      send(res, 200, meetingRoomOf(ctx).state((url.searchParams.get('v') ?? '').slice(0, 64)), { 'cache-control': 'no-store' });
    },
  },
  doc: {
    method: 'GET',
    path: '/meetings/doc',
    auth: 'session',
    async handle(ctx, { res, url }) {
      const reply: RoomDocReply = await meetingRoomOf(ctx).document((url.searchParams.get('t') ?? '').slice(0, 64));
      send(res, 'error' in reply ? STATUS[reply.error] : 200, reply, { 'cache-control': 'no-store' });
    },
  },
  /** The grilling panes at the meeting tables (herdr/grill-room.ts): on whenever herdr is the source, with or without task folders. */
  grills: {
    method: 'GET',
    path: '/meetings/grills',
    auth: 'session',
    handle(ctx, { res, url }) {
      send(res, 200, grillRoomOf(ctx).state((url.searchParams.get('v') ?? '').slice(0, 64)), { 'cache-control': 'no-store' });
    },
  },
} satisfies Record<string, Route>;

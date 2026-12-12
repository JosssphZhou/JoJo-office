// The Windows machine room's source: looks at the Windows box over ssh every 30 seconds, but only while
// a browser keeps asking (the page polls GET /serverroom/status), so an office nobody has open costs
// the box nothing. A look that fails or hangs makes the room offline; it never blocks anything else,
// since it is one asynchronous child process with at most one running at a time.

import { OFFLINE_ROOM, type ServerRoomState } from '../../shared/serverroom.js';
import type { Ctx } from '../office/context.js';
import { parseProbe } from './parse.js';
import { sshLook } from './probe.js';

/** How often the box is looked at while someone is watching. */
export const LOOK_EVERY_MS = 30_000;
/** How long after the last ask the looking stops. */
const IDLE_STOP_MS = 120_000;

export interface ServerRoom {
  /** The latest state, and makes sure it is being kept fresh. */
  state(): ServerRoomState;
  /** One look now (a no-op while one is running). Resolves when it is done. */
  look(): Promise<void>;
  stop(): void;
}

export interface ServerRoomOptions {
  /** Prints what the remote script printed, or rejects. Replaced in tests. */
  run?: () => Promise<string>;
  every?: number;
  now?: () => number;
}

export function createServerRoom(opts: ServerRoomOptions = {}): ServerRoom {
  const run = opts.run ?? sshLook;
  const every = opts.every ?? LOOK_EVERY_MS;
  const now = opts.now ?? Date.now;
  let state: ServerRoomState = OFFLINE_ROOM;
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<void> | undefined;
  let askedAt = 0;

  const look = (): Promise<void> => {
    running ??= (async () => {
      try {
        state = parseProbe(await run(), now());
      } catch {
        state = { ...OFFLINE_ROOM, at: now() };
      } finally {
        running = undefined;
      }
    })();
    return running;
  };
  const stop = () => {
    if (timer) clearInterval(timer);
    timer = undefined;
  };
  const start = () => {
    if (timer) return;
    void look();
    timer = setInterval(() => {
      if (now() - askedAt > IDLE_STOP_MS) return stop();
      void look();
    }, every);
    timer.unref();
  };
  return {
    state() {
      askedAt = now();
      start();
      return state;
    },
    look,
    stop,
  };
}

const rooms = new WeakMap<Ctx, ServerRoom>();
/** The office's machine room (made the first time it is asked for). */
export const serverRoomOf = (ctx: Ctx): ServerRoom => {
  let room = rooms.get(ctx);
  if (!room) rooms.set(ctx, (room = createServerRoom()));
  return room;
};

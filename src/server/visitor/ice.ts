// The STUN and TURN servers visitors' browsers use to reach each other for voice. Voice is peer to
// peer (client/voice.ts): the office only passes the browsers' offers along. Public STUN is enough
// when both sides can be reached directly; a pair behind strict NATs needs a TURN relay.
//
// A relay costs whoever runs it, so its login must not be one a visitor can keep: either each visitor
// gets a login of their own made from a coturn secret, or the office asks Cloudflare for a login that
// stops working after a day. The secret and Cloudflare's token stay on the server.
import { createHmac } from 'node:crypto';

export interface IceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface IceOptions {
  /** `turn:user:pass@host:3478` and the like (a login given here is the same for everyone, and stays valid). */
  turn: readonly string[];
  /** A coturn `static-auth-secret`, for the TURN servers above that come without a login. */
  turnSecret?: string;
  /** A Cloudflare Realtime TURN key: the office asks for a day's login with it, again every half day. */
  cloudflare?: { keyId: string; token: string };
}

export interface IceSource {
  /** The servers for one visitor. */
  servers(visitorId: string, now?: number): IceServer[];
  /** Fetches what has to be fetched (Cloudflare's login) and keeps it fresh. */
  start(): Promise<void>;
  stop(): void;
}

const STUN: IceServer = { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] };
/** How long a TURN login lasts (seconds), and how often Cloudflare's is fetched again. */
const TURN_TTL = 24 * 3600;
const REFRESH_MS = 12 * 3600_000;
const RETRY_MS = 5 * 60_000;
const CLOUDFLARE = 'https://rtc.live.cloudflare.com/v1/turn/keys';

/** `turn:user:pass@host:3478` is a TURN server with its login; anything else is passed on as it is. */
export function parseTurn(url: string): IceServer {
  const m = /^(turns?):([^:@]+):([^@]+)@(.+)$/.exec(url);
  return m ? { urls: `${m[1]}:${m[4]}`, username: decodeURIComponent(m[2]), credential: decodeURIComponent(m[3]) } : { urls: url };
}

/**
 * A TURN login as coturn's `use-auth-secret` checks it: the name is when it expires and whose it is,
 * the password that name signed with the secret.
 */
export function turnLogin(secret: string, visitorId: string, now: number): { username: string; credential: string } {
  const username = `${Math.floor(now / 1000) + TURN_TTL}:${visitorId}`;
  return { username, credential: createHmac('sha1', secret).update(username).digest('base64') };
}

/** What Cloudflare answered, kept only if it is a list of servers: nothing else of the answer reaches a browser. */
function iceServersOf(body: unknown): IceServer[] {
  const list = (body as { iceServers?: unknown } | null)?.iceServers;
  if (!Array.isArray(list)) return [];
  const text = (v: unknown) => (typeof v === 'string' && v.length < 512 ? v : undefined);
  return list.flatMap((s: { urls?: unknown; username?: unknown; credential?: unknown }) => {
    const urls = (Array.isArray(s?.urls) ? s.urls : [s?.urls]).filter((u): u is string => typeof u === 'string' && /^(stun|turns?):/.test(u));
    return urls.length ? [{ urls, ...(text(s.username) ? { username: text(s.username) } : {}), ...(text(s.credential) ? { credential: text(s.credential) } : {}) }] : [];
  });
}

export function iceSource(opts: IceOptions, fetcher: typeof fetch = fetch): IceSource {
  const given = opts.turn.map(parseTurn);
  let cloudflare: IceServer[] = [];
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;
  let warned = false;

  async function refresh() {
    const cf = opts.cloudflare;
    if (!cf || stopped) return;
    let next = RETRY_MS;
    try {
      const res = await fetcher(`${CLOUDFLARE}/${encodeURIComponent(cf.keyId)}/credentials/generate-ice-servers`, {
        method: 'POST',
        headers: { authorization: `Bearer ${cf.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ ttl: TURN_TTL }),
        signal: AbortSignal.timeout(10_000),
      });
      const servers = res.ok ? iceServersOf(await res.json()) : [];
      if (!servers.length) throw new Error(`HTTP ${res.status}`);
      cloudflare = servers;
      next = REFRESH_MS;
      warned = false;
    } catch (err) {
      // Voice still works where browsers reach each other directly; said once, without the key.
      if (!warned) console.warn(`agent-office visitor: couldn't get a TURN login from Cloudflare (${(err as Error).message}); trying again in a few minutes`);
      warned = true;
    }
    if (stopped) return;
    timer = setTimeout(() => void refresh(), next);
    timer.unref();
  }

  return {
    servers(visitorId, now = Date.now()) {
      return [STUN, ...given.map((s) => (opts.turnSecret && !s.username && /^turns?:/.test(String(s.urls)) ? { ...s, ...turnLogin(opts.turnSecret, visitorId, now) } : s)), ...cloudflare];
    },
    start: refresh,
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
  };
}

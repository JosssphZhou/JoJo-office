// `agent-office visitor`: starts the visitor office (see server.ts and docs/访客模式.md). It is an entry
// of its own (bin/agent-office.js picks it before the office's cli.ts is ever loaded), with its own few
// options: it reads none of the office's configuration and keeps no password.
import { startVisitorServer, VISITOR_DEFAULTS } from './server.js';
import type { VisitorOptions } from './context.js';

const HELP = `agent-office visitor — the office as a place to visit, with made-up employees

Usage:
  agent-office visitor [options]

Anyone who can open its address walks in with a name and a character: there is no
sign-in. They see demo employees at work, ride the elevator, play with the pets and
the games, and can talk to each other. Nothing in it comes from this machine's real
office: it starts no agent, reads no pane, no task file and no repository, and has no
way to type into a terminal, reply to an employee, hire one or change the building.

Options:
  -p, --port <n>          Port to listen on (default ${VISITOR_DEFAULTS.port}, env PORT)
  -H, --host <addr>       Address to bind (default 127.0.0.1: only this machine).
                          0.0.0.0 lets other computers in (env AGENT_OFFICE_VISITOR_HOST)
      --max-visitors <n>  The most people in at once (default ${VISITOR_DEFAULTS.maxVisitors}, env
                          AGENT_OFFICE_VISITOR_MAX). The next one waits at the door
      --no-chat           Visitors can't type to each other (env AGENT_OFFICE_VISITOR_CHAT=off)
      --trust-proxy       Behind a platform's router: read each visitor's address from
                          X-Forwarded-For (env AGENT_OFFICE_VISITOR_TRUST_PROXY=1)
      --address-header <name>
                          Behind a router that names each visitor in a header of its own,
                          read that one instead: fly-client-ip on Fly.io, cf-connecting-ip
                          behind a Cloudflare tunnel (env AGENT_OFFICE_VISITOR_ADDRESS_HEADER)
      --turn <url>        Add a TURN server for voice (repeatable), e.g.
                          turn:turn.example.com:3478 (env AGENT_OFFICE_TURN, several
                          separated by spaces)
      --state <dir>       Keep the dog's name and the jukebox's tune in this folder across restarts
                          (default: a new temporary folder each run)
      --public <dir>      Serve this client bundle instead of the built one
  -h, --help              Show this help

A TURN relay's login is never typed on the command line. Set one of these in the
environment instead:
  AGENT_OFFICE_TURN_SECRET        the --turn servers' shared secret (coturn's
                                  static-auth-secret): each visitor gets a login of
                                  their own that lasts a day
  AGENT_OFFICE_TURN_CF_KEY_ID     a Cloudflare Realtime TURN key and its API token:
  AGENT_OFFICE_TURN_CF_TOKEN      the office asks Cloudflare for a day's login

Voice needs a secure page: https (a tunnel or a platform gives you one), or localhost.
`;

function fail(message: string): never {
  console.error(`agent-office visitor: ${message}`);
  process.exit(2);
}

/** A header's name as Node lists it (lower case), or nothing for none. */
function headerName(given: string | undefined, from: string): string | undefined {
  const name = (given ?? '').trim().toLowerCase();
  if (!name) return undefined;
  if (!/^[a-z0-9-]{1,64}$/.test(name)) fail(`${from} needs a header's name, like fly-client-ip`);
  return name;
}

export function visitorOptions(argv: string[], env: NodeJS.ProcessEnv = process.env): VisitorOptions {
  const on = (v: string | undefined) => /^(1|true|yes|on)$/i.test((v ?? '').trim());
  const opts: VisitorOptions = {
    ...VISITOR_DEFAULTS,
    host: env.AGENT_OFFICE_VISITOR_HOST || VISITOR_DEFAULTS.host,
    port: Number(env.PORT) || VISITOR_DEFAULTS.port,
    maxVisitors: Number(env.AGENT_OFFICE_VISITOR_MAX) || VISITOR_DEFAULTS.maxVisitors,
    chat: !/^(0|false|no|off)$/i.test((env.AGENT_OFFICE_VISITOR_CHAT ?? '').trim()),
    trustProxy: on(env.AGENT_OFFICE_VISITOR_TRUST_PROXY),
    addressHeader: headerName(env.AGENT_OFFICE_VISITOR_ADDRESS_HEADER, 'AGENT_OFFICE_VISITOR_ADDRESS_HEADER'),
    turn: (env.AGENT_OFFICE_TURN ?? '').split(/\s+/).filter(Boolean),
    turnSecret: env.AGENT_OFFICE_TURN_SECRET || undefined,
    turnCloudflare: env.AGENT_OFFICE_TURN_CF_KEY_ID && env.AGENT_OFFICE_TURN_CF_TOKEN ? { keyId: env.AGENT_OFFICE_TURN_CF_KEY_ID, token: env.AGENT_OFFICE_TURN_CF_TOKEN } : undefined,
  };
  const value = (i: number, flag: string) => {
    const v = argv[i + 1];
    if (v === undefined || v.startsWith('--')) fail(`${flag} needs a value`);
    return v;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    switch (a) {
      case '-h':
      case '--help':
        process.stdout.write(HELP);
        process.exit(0);
      case '-p':
      case '--port':
        opts.port = Number(value(i++, a));
        break;
      case '-H':
      case '--host':
        opts.host = value(i++, a);
        break;
      case '--max-visitors':
        opts.maxVisitors = Number(value(i++, a));
        break;
      case '--no-chat':
        opts.chat = false;
        break;
      case '--trust-proxy':
        opts.trustProxy = true;
        break;
      case '--address-header':
        opts.addressHeader = headerName(value(i++, a), a);
        break;
      case '--turn':
        opts.turn = [...opts.turn, value(i++, a)];
        break;
      case '--state':
        opts.stateDir = value(i++, a);
        break;
      case '--public':
        opts.publicDir = value(i++, a);
        break;
      default:
        fail(`unknown option ${a} (see agent-office visitor --help)`);
    }
  }
  if (!Number.isInteger(opts.port) || opts.port < 0 || opts.port > 65535) fail('invalid --port');
  if (!Number.isInteger(opts.maxVisitors) || opts.maxVisitors < 1 || opts.maxVisitors > 200) fail('--max-visitors is a whole number from 1 to 200');
  return opts;
}

export async function visitorCommand(argv: string[]) {
  const opts = visitorOptions(argv);
  let office: Awaited<ReturnType<typeof startVisitorServer>>;
  try {
    office = await startVisitorServer(opts);
  } catch (err) {
    const e = err as NodeJS.ErrnoException;
    fail(e.code === 'EADDRINUSE' ? `port ${opts.port} is already in use (try --port)` : e.message);
  }
  const loopback = opts.host === 'localhost' || opts.host === '::1' || opts.host.startsWith('127.');
  const everywhere = opts.host === '0.0.0.0' || opts.host === '::';
  console.log(`
  🏢  agent-office visitor is open

  http://${everywhere || loopback ? 'localhost' : opts.host}:${office.port}${loopback ? '\n  (only this computer can open it: --host 0.0.0.0, or a tunnel, lets visitors in)' : ''}

  demo data only: no agents, no panes, no files of this machine
  up to ${opts.maxVisitors} visitors at once · chat ${opts.chat ? 'on' : 'off'} · TURN ${opts.turnCloudflare ? 'Cloudflare' : opts.turn.length ? `${opts.turn.length} server${opts.turn.length === 1 ? '' : 's'}` : 'none (voice is peer to peer over public STUN)'}
`);
  let closing = false;
  const stop = () => {
    if (closing) process.exit(1);
    closing = true;
    console.log('\n  closing the visitor office…');
    office.shutdown();
    setTimeout(() => process.exit(0), 300);
  };
  process.on('unhandledRejection', (err) => console.error('agent-office visitor: unhandled rejection', err));
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

// Run as a program (bin/agent-office.js imports it for `agent-office visitor`; `tsx src/server/visitor/main.ts` runs it from source).
const asProgram = process.argv[1] && /visitor[\\/]main\.(ts|js)$/.test(process.argv[1]);
if (asProgram) await visitorCommand(process.argv.slice(2));

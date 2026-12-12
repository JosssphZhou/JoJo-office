import { ensureStopped } from './lock.js';
import { RoomStore } from './store.js';
import path from 'node:path';
import { visitorOptions } from '../visitor/main.js';
import { startRoomServer } from './server.js';
export async function roomCommand(argv: string[]) {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(
      'agent-office room --state <persistent-folder> [--host 127.0.0.1] [--port 4720] [--public <bundle>] [--max-visitors 24] [--address-header cf-connecting-ip] [--turn <url>]\nHTTPS proxy required. --recover-owner writes a new owner login file; stop the room service before running it and restart afterwards. TURN credentials use AGENT_OFFICE_TURN_SECRET or AGENT_OFFICE_TURN_CF_KEY_ID / AGENT_OFFICE_TURN_CF_TOKEN.\n--allow-insecure is only for loopback development.',
    );
    return;
  }
  const insecure = argv.includes('--allow-insecure');
  const opts = visitorOptions(argv.filter((a) => a !== '--allow-insecure' && a !== '--recover-owner'));
  if (!opts.stateDir) throw Error('room requires --state with a persistent private directory');
  if (insecure && !['127.0.0.1', '::1', 'localhost'].includes(opts.host))
    throw Error('--allow-insecure requires a loopback host');
  if (argv.includes('--recover-owner')) {
    ensureStopped(opts.stateDir);
    new RoomStore(opts.stateDir).recoverOwner();
    console.log(`Owner login file: ${path.resolve(opts.stateDir, 'owner-token')}`);
    return;
  }
  const app = await startRoomServer({
    ...opts,
    stateDir: opts.stateDir,
    secureCookies: !insecure,
  });
  console.log(`Office room listening on ${opts.host}:${app.port}`);
  console.log(`Owner invitation file: ${path.join(app.stateDir, 'owner-token')}`);
  console.log(`Publisher credential file: ${path.join(app.stateDir, 'publisher-token')}`);
  process.once('SIGTERM', () => app.shutdown());
  process.once('SIGINT', () => app.shutdown());
}

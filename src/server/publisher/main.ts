import { startPublisher } from './index.js';

function run(args: string[]): void {
  const values = new Map<string, string>();
  const allowed = new Set(['--source', '--url', '--token-file']);
  for (let i = 0; i < args.length; i += 2) {
    if (!allowed.has(args[i]) || !args[i + 1] || args[i + 1].startsWith('--')) throw new Error('Usage: agent-office publish --url wss://HOST/room/publisher --token-file FILE [--source ws://127.0.0.1:4610/ws]');
    values.set(args[i], args[i + 1]);
  }
  if (!values.has('--url') || !values.has('--token-file')) throw new Error('Publisher requires --url and --token-file');
  const publisher = startPublisher({
    source: values.get('--source') ?? 'ws://127.0.0.1:4610/ws',
    destination: values.get('--url')!, tokenFile: values.get('--token-file')!,
    status: status => process.stdout.write(`office publisher: ${status}\n`),
  });
  const stop = () => publisher.stop();
  process.once('SIGTERM', stop); process.once('SIGINT', stop);
}

/** Configuration failures must not echo a malformed URL or a credential-file error. */
export function publisherCommand(args: string[] = process.argv.slice(2)): void {
  try { run(args); } catch {
    process.stderr.write('office publisher: configuration-failed\n');
    process.exitCode = 1;
  }
}

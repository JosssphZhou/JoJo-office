// Starts the Balatro installed on this Mac. This is all it does: it runs `open -a Balatro`, with no argument
// from a request, so the office can't be made to open anything else. `open` brings the game to the front when
// it is already running, so a second click does the right thing too.
import { execFile } from 'node:child_process';
import type { BalatroReply } from '../../shared/bossoffice.js';

/** Runs one command with fixed arguments and says how it ended: its exit code (0 for none), or null if it could not run. */
export type Run = (file: string, args: readonly string[]) => Promise<{ code: number | null; stderr: string }>;

const runCommand: Run = (file, args) =>
  new Promise((resolve) => {
    execFile(file, [...args], { timeout: 10_000 }, (err, _stdout, stderr) => {
      if (!err) return resolve({ code: 0, stderr });
      const code = typeof (err as { code?: unknown }).code === 'number' ? ((err as { code: number }).code) : null;
      resolve({ code, stderr: String(stderr || err.message) });
    });
  });

/** The only command this module runs to start the game. */
export const OPEN_ARGS = ['-a', 'Balatro'] as const;
/** Finds the running game by its process name (exactly, so another process that merely mentions Balatro doesn't count), to tell a launch from a bring-to-front. */
export const RUNNING_ARGS = ['-x', 'Balatro'] as const;

/** A launch started less than this long ago is answered with the same result instead of starting another. */
const SAME_LAUNCH_MS = 1500;

export interface Launcher {
  (): Promise<BalatroReply>;
}

/** The launcher, with the platform and the way to run a command as parameters, so a test needn't open a game. */
export function makeLauncher(run: Run = runCommand, platform: string = process.platform, now: () => number = Date.now): Launcher {
  let last: { at: number; reply: Promise<BalatroReply> } | undefined;
  return () => {
    if (last && now() - last.at < SAME_LAUNCH_MS) return last.reply;
    const reply = start(run, platform);
    last = { at: now(), reply };
    return reply;
  };
}

async function start(run: Run, platform: string): Promise<BalatroReply> {
  if (platform !== 'darwin') return { ok: false, error: 'unsupported' };
  const wasRunning = (await run('pgrep', RUNNING_ARGS)).code === 0;
  const done = await run('open', OPEN_ARGS);
  if (done.code === 0) return { ok: true, wasRunning };
  // `open` says this when no application has that name.
  return { ok: false, error: /unable to find application/i.test(done.stderr) ? 'missing' : 'failed' };
}

export const launchBalatro: Launcher = makeLauncher();

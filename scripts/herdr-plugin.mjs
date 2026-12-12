#!/usr/bin/env node
// The herdr plugin's entry point (see herdr-plugin.toml). herdr starts it as a plugin command, with
// HERDR_PLUGIN_ROOT, HERDR_PLUGIN_CONFIG_DIR, HERDR_PLUGIN_STATE_DIR and HERDR_BIN_PATH in the environment.
//
//   pane    runs the office in the foreground, in a herdr pane: the pane is the server, so closing it stops the office
//   open    starts that pane unless the office is already answering, then opens the office in the browser
//   stop    stops the office that `pane` started
//   status  says whether the office is answering, and where
//
// Settings are KEY=VALUE lines in `$HERDR_PLUGIN_CONFIG_DIR/env` (PORT, and any AGENT_OFFICE_* variable, see docs/install-for-agents.md).
// Nothing here needs more than Node 20.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = process.env.HERDR_PLUGIN_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG_DIR = process.env.HERDR_PLUGIN_CONFIG_DIR || path.join(os.homedir(), '.config/agent-office-plugin');
const STATE_DIR = process.env.HERDR_PLUGIN_STATE_DIR || path.join(os.homedir(), '.local/state/agent-office-plugin');
const PID_FILE = path.join(STATE_DIR, 'office.pid');
const PLUGIN_ID = process.env.HERDR_PLUGIN_ID || 'JoJo-office';
const DEFAULT_PORT = 4650;
const READY_MS = 30_000;

/** `KEY=VALUE` lines of the settings file, `#` for comments. A missing file is no settings. */
export function readSettings(file) {
  const out = {};
  let text = '';
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return out;
  }
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const eq = t.indexOf('=');
    if (eq <= 0) continue;
    out[t.slice(0, eq).trim()] = t.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
  }
  return out;
}

/** The environment the office runs with: herdr's own, then the settings file on top. */
export function officeEnv(base = process.env, settings = readSettings(path.join(CONFIG_DIR, 'env'))) {
  const env = { ...base, ...settings };
  // The office names employees with a small model and sends pane text to its API: off unless the user turns it on.
  if (!settings.AGENT_OFFICE_NAMER) env.AGENT_OFFICE_NAMER = 'off';
  env.AGENT_OFFICE_HERDR = '1';
  return env;
}

const portOf = (env) => {
  const n = Number(env.PORT || env.AGENT_OFFICE_PORT || DEFAULT_PORT);
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : DEFAULT_PORT;
};
const origin = (port) => `http://127.0.0.1:${port}`;
const link = (url) => (process.stdout.isTTY ? `\x1b]8;;${url}\x1b\\${url}\x1b]8;;\x1b\\` : url);

async function healthy(port) {
  try {
    const res = await fetch(`${origin(port)}/api/health`, { signal: AbortSignal.timeout(1500) });
    return res.ok && (await res.json()).ok === true;
  } catch {
    return false;
  }
}

/** Tells the user what went wrong and, in a terminal, waits for Enter, so a pane that is about to close can be read. */
async function fail(message) {
  console.error(`\n  JoJo-office: ${message}\n`);
  if (process.stdin.isTTY) {
    process.stdout.write('  Press Enter to close this pane. ');
    await new Promise((resolve) => {
      process.stdin.once('data', resolve);
      process.stdin.resume();
    });
  }
  process.exit(1);
}

async function pane() {
  const env = officeEnv();
  const port = portOf(env);
  const entry = path.join(ROOT, 'dist/server/server/cli.js');
  if (!existsSync(entry)) return fail(`the office is not built (${entry} is missing). Run: cd ${ROOT} && npm ci && npm run build`);
  if (await healthy(port)) return fail(`an office is already answering on ${origin(port)}. Open it with the "Open the office" action, or set PORT in ${path.join(CONFIG_DIR, 'env')}.`);
  mkdirSync(STATE_DIR, { recursive: true });
  const home = env.AGENT_OFFICE_HOME || path.join(STATE_DIR, 'office');
  console.log(`\n  🏢 JoJo-office: the 3D office for the agents in your herdr\n  ${link(`${origin(port)}/?overview`)}\n  data: ${home}\n  Close this pane to close the office.\n`);
  const child = spawn(process.execPath, [path.join(ROOT, 'bin/agent-office.js'), '--source', 'herdr', '--port', String(port), '--home', home, '--no-open'], { cwd: ROOT, env, stdio: 'inherit' });
  writeFileSync(PID_FILE, `${process.pid}\n`, { mode: 0o600 });
  const forward = (signal) => () => child.kill(signal);
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, forward(s));
  child.on('exit', async (code, signal) => {
    rmSync(PID_FILE, { force: true });
    // A failure to start (the port is taken, say) is shown until you press Enter, instead of closing the pane under it.
    if (code) await fail(`the office stopped with exit code ${code}; the lines above say why`);
    process.exit(code ?? (signal ? 1 : 0));
  });
}

/** Opens `url` in the user's browser; false when this machine has no way to. */
function openBrowser(url) {
  const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'linux' ? 'xdg-open' : '';
  if (!cmd) return false;
  const r = spawnSync(cmd, [url], { stdio: 'ignore' });
  return r.status === 0;
}

async function open() {
  const env = officeEnv();
  const port = portOf(env);
  const url = `${origin(port)}/?overview`;
  if (!(await healthy(port))) {
    const herdr = process.env.HERDR_BIN_PATH || 'herdr';
    // A tab of its own, so the server's log does not take a split from the pane you are working in.
    const r = spawnSync(herdr, ['plugin', 'pane', 'open', '--plugin', PLUGIN_ID, '--entrypoint', 'office', '--placement', 'tab', '--no-focus'], { encoding: 'utf8' });
    if (r.status !== 0) {
      console.error(`could not open the office pane: ${(r.stderr || r.stdout || '').trim()}`);
      return process.exit(1);
    }
    const deadline = Date.now() + READY_MS;
    while (Date.now() < deadline && !(await healthy(port))) await new Promise((r) => setTimeout(r, 300));
    if (!(await healthy(port))) {
      console.error(`the office did not answer on ${origin(port)} within ${READY_MS / 1000} s; look at its pane (the newest tab)`);
      return process.exit(1);
    }
  }
  console.log(`office: ${url}`);
  if (!env.AGENT_OFFICE_NO_BROWSER && !openBrowser(url)) console.log('no browser could be opened from here; open the address above yourself');
}

function stop() {
  let pid = 0;
  try {
    pid = Number(readFileSync(PID_FILE, 'utf8').trim());
  } catch {
    // no pid file
  }
  if (!Number.isInteger(pid) || pid <= 0) {
    console.log('no office started by this plugin is running');
    return;
  }
  try {
    process.kill(pid, 'SIGTERM');
    console.log(`stopping the office (process ${pid})`);
  } catch {
    rmSync(PID_FILE, { force: true });
    console.log('the office had already stopped');
  }
}

async function status() {
  const port = portOf(officeEnv());
  const up = await healthy(port);
  console.log(up ? `office is answering at ${origin(port)}/?overview` : `office is not answering on ${origin(port)}`);
  process.exit(up ? 0 : 1);
}

const commands = { pane, open, stop, status };
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const run = commands[process.argv[2]];
  if (!run) {
    console.error(`usage: herdr-plugin.mjs ${Object.keys(commands).join('|')}`);
    process.exit(2);
  }
  await run();
}

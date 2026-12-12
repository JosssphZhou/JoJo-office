// Which office the client opens, and which launchd job (if any) it may start when the office is down.
// Looked up in this order, the first one that gives a value wins:
//   1. the environment: AGENT_OFFICE_DESKTOP_PORT, AGENT_OFFICE_DESKTOP_LAUNCHD_LABEL
//   2. config.json in the client's data folder (~/Library/Application Support/Agent 办公室/), or the file
//      AGENT_OFFICE_DESKTOP_CONFIG names. An app opened from Finder gets no shell environment, so this is
//      where a port or a label for a client you open by double-click goes.
//   3. office.json inside the app, which `npm run desktop:build` writes when those two variables are set
//      while it runs.
// With nothing set the client opens port 4650, the port the herdr plugin starts the office on, and has no
// launchd job to start: with the office down it only waits.
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_PORT = 4650;
export const APP_NAME = 'Agent 办公室';

const LABEL = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

function parsePort(value) {
  const n = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : value;
  return Number.isInteger(n) && n >= 1 && n <= 65535 ? n : undefined;
}

function parseLabel(value) {
  return typeof value === 'string' && LABEL.test(value.trim()) ? value.trim() : undefined;
}

/** The client's own config file: `config.json` in its data folder, unless AGENT_OFFICE_DESKTOP_CONFIG names another. */
export function userConfigFile(env = process.env, home = os.homedir()) {
  return env.AGENT_OFFICE_DESKTOP_CONFIG || path.join(home, 'Library/Application Support', APP_NAME, 'config.json');
}

/** `office.json` next to the client's code, when the build wrote one. */
export const packagedConfigFile = path.join(import.meta.dirname, 'office.json');

function fromFile(file, read) {
  try {
    const raw = JSON.parse(read(file, 'utf8'));
    return raw && typeof raw === 'object' ? { port: parsePort(raw.port), launchdLabel: parseLabel(raw.launchdLabel) } : {};
  } catch {
    return {};
  }
}

/** What the client uses: `port`, `url` (the office's address) and `launchdLabel` (undefined when there is none). */
export function readDesktopConfig({ env = process.env, files = [userConfigFile(env), packagedConfigFile], read = readFileSync } = {}) {
  const sources = [
    { port: parsePort(env.AGENT_OFFICE_DESKTOP_PORT), launchdLabel: parseLabel(env.AGENT_OFFICE_DESKTOP_LAUNCHD_LABEL) },
    ...files.map((file) => fromFile(file, read)),
  ];
  const port = sources.find((s) => s.port)?.port ?? DEFAULT_PORT;
  const launchdLabel = sources.find((s) => s.launchdLabel)?.launchdLabel;
  return { port, url: `http://127.0.0.1:${port}`, launchdLabel };
}

export const desktopConfig = readDesktopConfig();

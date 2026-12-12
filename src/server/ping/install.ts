import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const GAME_WAD = 'Game/DATA/FINAL/Maps/Shipping/Common.wad.client';

/** Only known installation roots; never crawl the user's disks. */
export function gameCandidates(platform = process.platform, env = process.env, home = os.homedir()): string[] {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const override = env.AGENT_OFFICE_PING_GAME_DIR?.trim();
  const defaults = platform === 'win32' ? [
    p.join(env.SystemDrive || 'C:', 'Riot Games', 'League of Legends'),
    p.join(env.ProgramFiles || 'C:\\Program Files', 'Riot Games', 'League of Legends'),
    p.join(env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Riot Games', 'League of Legends'),
    ...['D:', 'E:'].map(drive => p.join(drive, 'Riot Games', 'League of Legends')),
  ] : platform === 'darwin' ? [
    '/Applications/League of Legends.app/Contents/LoL',
    p.join(home, 'Applications/League of Legends.app/Contents/LoL'),
    '/Applications/Riot Games/League of Legends.app/Contents/LoL',
  ] : [];
  return [...new Set([...(override && p.isAbsolute(override) ? [override] : []), ...defaults])];
}

export function findGame(candidates = gameCandidates()): string | undefined {
  return candidates.find(root => existsSync(path.join(root, GAME_WAD)));
}

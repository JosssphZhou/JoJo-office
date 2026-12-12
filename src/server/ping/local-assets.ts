import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Ctx } from '../office/context.js';
import { findGame, gameCandidates, GAME_WAD } from './install.js';

export const LOCAL_PING_PATH = '/ping-assets/local';
export const LOCAL_ASSET_FILES = [
  ...['pingwheel_retreatrender', 'push', 'pingwheel_pushrender', 'omw', 'all_in', 'pingwheel_allin_render_01', 'pingwheel_allin_render_02', 'assist_me', 'need_vision', 'enemy_missing', 'enemy_vision', 'pingwheel_enemyvisionrender', 'generic_ping'].map(n => `${n}.png`),
  ...['SRP_12', 'SRP_9', 'OnMyWay', 'SRP_4', 'ComeHere', 'SRP_7', 'MIA', 'AreaIsWarded', 'button'].map(n => `${n}.wav`),
];
export interface LocalAssetsState {
  enabled: boolean;
  pingAssets: boolean;
  source: 'personal' | 'game' | 'default';
  status: 'off' | 'ready' | 'missing' | 'failed';
}
export interface LocalAssetsOptions {
  env?: NodeJS.ProcessEnv;
  candidates?: () => string[];
  extract?: (root: string, output: string) => Promise<void>;
}
const complete = (dir: string) => LOCAL_ASSET_FILES.every(name => {
  try {
    const data = readFileSync(path.join(dir, name));
    return name.endsWith('.png') ? data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) : data.subarray(0, 4).toString() === 'RIFF' && data.subarray(8, 12).toString() === 'WAVE';
  } catch { return false; }
});

/** Opt-in local extraction. No game bytes or credentials leave this machine. */
export class LocalPingAssets {
  private enabled = false;
  private pending?: Promise<string | undefined>;
  private preparing = false;
  private status: LocalAssetsState['status'] = 'off';
  private readonly prefs: string;
  private readonly env: NodeJS.ProcessEnv;
  constructor(private dataDir: string, private options: LocalAssetsOptions = {}) {
    this.env = options.env ?? process.env;
    this.prefs = path.join(dataDir, 'ping-local.json');
    try { this.enabled = JSON.parse(readFileSync(this.prefs, 'utf8')).enabled === true; } catch { /* Default off. */ }
  }
  async state(): Promise<LocalAssetsState> {
    const dir = await this.directory();
    return { enabled: this.enabled, pingAssets: !!dir, source: dir ? (this.env.AGENT_OFFICE_PING_ASSETS?.trim() ? 'personal' : 'game') : 'default', status: this.status };
  }
  async set(enabled: boolean) {
    // Save our own preference atomically; retain the previous value if saving fails.
    mkdirSync(this.dataDir, { recursive: true, mode: 0o700 });
    const tmp = `${this.prefs}.tmp`;
    writeFileSync(tmp, JSON.stringify({ enabled }) + '\n', { mode: 0o600 });
    if (existsSync(this.prefs)) copyFileSync(this.prefs, `${this.prefs}.bak`);
    renameSync(tmp, this.prefs);
    this.enabled = enabled;
    return this.state();
  }
  async directory(): Promise<string | undefined> {
    const personal = this.env.AGENT_OFFICE_PING_ASSETS?.trim();
    if (personal) { this.status = 'ready'; return personal; }
    if (!this.enabled) { this.status = 'off'; return; }
    // Concurrent requests share one extraction; failures retry on the next explicit toggle.
    if (!this.pending) {
      this.preparing = true;
      this.pending = this.prepare().catch(() => { this.status = 'failed'; return undefined; }).finally(() => { this.preparing = false; });
    }
    const result = await this.pending;
    return this.enabled ? result : undefined;
  }
  async retry(enabled: boolean) { if (!this.preparing) this.pending = undefined; return this.set(enabled); }
  private async prepare(): Promise<string | undefined> {
    const root = findGame(this.options.candidates?.() ?? gameCandidates(process.platform, this.env));
    if (!root) { this.status = 'missing'; return; }
    const wad = statSync(path.join(root, GAME_WAD));
    const key = createHash('sha256').update(`1:${root}:${wad.size}:${wad.mtimeMs}`).digest('hex').slice(0, 24);
    const cache = path.join(this.dataDir, 'ping-local-assets');
    const output = path.join(cache, key);
    if (complete(output)) { this.status = 'ready'; return output; }
    mkdirSync(cache, { recursive: true, mode: 0o700 });
    const stage = mkdtempSync(path.join(cache, 'extract-'));
    try {
      if (this.options.extract) await this.options.extract(root, stage);
      else await this.extract(root, stage);
      if (!complete(stage)) throw new Error('incomplete signal assets');
      // Never replace an existing cache; failed old output stays available for inspection.
      const destination = existsSync(output) ? `${output}-${path.basename(stage)}` : output;
      renameSync(stage, destination);
      this.status = 'ready';
      return destination;
    } catch {
      this.status = 'failed';
      return undefined;
    } finally { rmSync(stage, { recursive: true, force: true }); }
  }
  private extract(root: string, output: string) {
    // Source and packaged server modules live at different depths.
    let base = path.dirname(fileURLToPath(import.meta.url));
    while (!existsSync(path.join(base, 'package.json'))) {
      const parent = path.dirname(base);
      if (parent === base) throw new Error('signal extractor package not found');
      base = parent;
    }
    const script = path.join(base, 'scripts/ping-extract/extract.py');
    const python = this.env.AGENT_OFFICE_PING_PYTHON || (process.platform === 'win32' ? 'py' : 'python3.14');
    const args = [...(!this.env.AGENT_OFFICE_PING_PYTHON && process.platform === 'win32' ? ['-3.14'] : []), script, '--league', root, '--out', output, '--vgmstream', this.env.AGENT_OFFICE_PING_VGMSTREAM || 'vgmstream-cli'];
    const env = Object.fromEntries(Object.entries(this.env).filter(([k]) => !k.startsWith('HERDR_')));
    return new Promise<void>((resolve, reject) => execFile(python, args, { env: { ...env, PYTHONDONTWRITEBYTECODE: '1' }, timeout: 120000, maxBuffer: 1 << 20 }, error => error ? reject(error) : resolve()));
  }
}
const active = new WeakMap<Ctx, LocalPingAssets>();
export function localPingAssets(ctx: Ctx): LocalPingAssets {
  let assets = active.get(ctx);
  if (!assets) { assets = new LocalPingAssets(ctx.cfg.dataDir); active.set(ctx, assets); }
  return assets;
}

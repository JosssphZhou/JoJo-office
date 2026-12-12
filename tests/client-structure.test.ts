import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const client = path.join(import.meta.dirname, '../src/client');
const read = (file: string) => readFileSync(file, 'utf8');



test('main.ts or the owning feature installs each part once', () => {
  const main = read(path.join(client, 'main.ts'));
  // Internal parts register through their feature, not a second install in main.ts.
  const owners: Record<string, string> = {
    installNews: 'owl/index.ts',
    installGuardGreeting: 'visitor-rules/index.ts',
    installTvFilm: 'tv/index.ts',
    installOwlScenery: 'owl/index.ts',
    installTodayBoard: 'linear/index.ts',
    installBuliVoice: 'buli-chat/index.ts',
    installBuliLive: 'buli-voice/index.ts',
  };
  const features = readdirSync(path.join(client, 'features')).filter((d) => statSync(path.join(client, 'features', d)).isDirectory());
  for (const f of features) {
    const dir = path.join(client, 'features', f);
    const installs = readdirSync(dir)
      .filter((x) => x.endsWith('.ts'))
      .flatMap((x) => [...read(path.join(dir, x)).matchAll(/^export function (install\w+)\(/gm)].map((m) => m[1]));
    assert.ok(installs.length, `features/${f} has an install function`);
    for (const name of installs) {
      const owner = owners[name];
      const file = owner ? `features/${owner}` : 'main.ts';
      const source = owner ? read(path.join(client, file)) : main;
      const calls = new RegExp(`\\b${name}\\s*\\(\\s*ctx\\s*[,)]`, 'g');
      assert.equal([...source.matchAll(calls)].length, 1, `${file} calls ${name} once`);
      if (owner) assert.equal([...main.matchAll(calls)].length, 0, `main.ts does not also call ${name}`);
    }
  }
});

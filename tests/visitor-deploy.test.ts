// Regression checks through the actual deployment entry point, without a Fly.io account.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const script = resolve('deploy/visitor.sh');
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'visitor-deploy-'));
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  symlinkSync(process.execPath, join(bin, 'node'));
  const log = join(dir, 'calls');
  const config = join(dir, 'config');
  writeFileSync(join(bin, 'flyctl'), `#!/bin/bash
printf '%s\\n' "$*" >> "$VISITOR_TEST_LOG"
case "$1 $2" in
  'auth whoami') exit "\${VISITOR_TEST_AUTH:-0}" ;;
  'apps list') echo '[]'; exit "\${VISITOR_TEST_LIST:-0}" ;;
  'deploy '*)
    while [[ $# -gt 0 ]]; do
      if [[ "$1" == --config ]]; then printf '%s' "$2" > "$VISITOR_TEST_CONFIG"; cat "$2" > "$VISITOR_TEST_CONFIG.copy"; fi
      shift
    done
    exit "\${VISITOR_TEST_DEPLOY:-0}" ;;
esac
`, { mode: 0o755 });
  const run = (...args: string[]) => spawnSync('/bin/bash', [script, ...args], {
    encoding: 'utf8', env: { ...process.env, PATH: `${bin}:/usr/bin:/bin`, VISITOR_TEST_LOG: log, VISITOR_TEST_CONFIG: config },
  });
  return { dir, log, config, run, bin, close: () => rmSync(dir, { recursive: true, force: true }) };
}

test('deployment rejects a region that could alter the generated config, before calling Fly', () => {
  const f = fixture();
  try {
    const r = f.run('up', '--region', 'nrt/evil');
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /three-character region/);
    assert.equal(existsSync(f.log), false);
  } finally { f.close(); }
});

for (const [name, env] of [['app list fails', { VISITOR_TEST_LIST: '1' }], ['login fails', { VISITOR_TEST_AUTH: '1' }]] as const) {
  test(`deployment makes no remote changes when ${name}`, () => {
    const f = fixture();
    try {
      const r = spawnSync('/bin/bash', [script, 'up'], { encoding: 'utf8', env: {
        ...process.env, PATH: `${f.bin}:/usr/bin:/bin`, VISITOR_TEST_LOG: f.log, ...env,
      } });
      assert.notEqual(r.status, 0);
      assert.match(r.stderr, /尚未创建或部署应用/);
      assert.doesNotMatch(readFileSync(f.log, 'utf8'), /apps create|deploy /);
    } finally { f.close(); }
  });
}

for (const status of [0, 1]) {
  test(`deployment cleans its generated config after Fly exits ${status}`, () => {
    const f = fixture();
    try {
      const r = spawnSync('/bin/bash', [script, 'up', '--app', 'visitor-test', '--region', 'sin'], {
        encoding: 'utf8', env: { ...process.env, PATH: `${f.bin}:/usr/bin:/bin`, VISITOR_TEST_LOG: f.log,
          VISITOR_TEST_CONFIG: f.config, VISITOR_TEST_DEPLOY: String(status) },
      });
      assert.equal(r.status, status, r.stderr);
      const config = readFileSync(f.config, 'utf8');
      assert.equal(existsSync(config), false, 'temporary Fly config was removed');
      const copy = readFileSync(`${f.config}.copy`, 'utf8');
      assert.match(copy, /app = "visitor-test"/);
      assert.match(copy, /primary_region = "sin"/);
      assert.match(readFileSync(f.log, 'utf8'), /--ha=false --primary-region sin --regions sin/);
      assert.equal(r.stdout.includes('https://visitor-test.fly.dev'), status === 0);
    } finally { f.close(); }
  });
}

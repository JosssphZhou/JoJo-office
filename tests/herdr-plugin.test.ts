// The herdr plugin: the manifest herdr reads, the launcher script it runs, and the two defaults that
// keep a stranger's office from reaching for the maintainer's files or sending pane text to a model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { officeEnv, readSettings } from '../scripts/herdr-plugin.mjs';
import { herdrBin } from '../src/server/herdr/bin.js';
import { watchedRepos } from '../src/server/herdr/ceremony.js';
import { roomHost, sshLook } from '../src/server/serverroom/probe.js';

const root = path.join(import.meta.dirname, '..');
const manifest = readFileSync(path.join(root, 'herdr-plugin.toml'), 'utf8');

test('the manifest has what herdr requires and points at files that exist', () => {
  const scripts = [...manifest.matchAll(/scripts\/[\w.-]+\.mjs/g)].map((m) => m[0]);
  assert.ok(scripts.length > 0, 'the manifest references its entry points');
  for (const s of scripts) assert.ok(existsSync(path.join(root, s)), s);
  const paneId = /^\[\[panes\]\]\nid = "([^"]+)"/m.exec(manifest)?.[1];
  const entrypoint = /'--entrypoint', '([^']+)'/.exec(readFileSync(path.join(root, 'scripts/herdr-plugin.mjs'), 'utf8'))?.[1];
  assert.ok(paneId, 'the manifest names its pane');
  assert.equal(entrypoint, paneId, 'the open action starts the pane declared by the manifest');
});

test('settings are KEY=VALUE lines; comments, blanks and quotes are tolerated, and a missing file is no settings', () => {
  assert.deepEqual(readSettings('/nonexistent/env'), {});
  const dir = mkdtempSync(path.join(os.tmpdir(), 'plugin-env-'));
  try {
    const file = path.join(dir, 'env');
    writeFileSync(file, '# a comment\n\nPORT=4705\nAGENT_OFFICE_X = "two words"\nbroken line\n');
    assert.deepEqual(readSettings(file), { PORT: '4705', AGENT_OFFICE_X: 'two words' });
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('the naming model, which gets pane text, is off unless the user turns it on', () => {
  assert.equal(officeEnv({ PATH: '/bin' }, {}).AGENT_OFFICE_NAMER, 'off');
  assert.equal(officeEnv({ PATH: '/bin' }, { AGENT_OFFICE_NAMER: 'on' }).AGENT_OFFICE_NAMER, 'on');
  assert.equal(officeEnv({ PATH: '/bin' }, {}).AGENT_OFFICE_HERDR, '1');
});

test('the office runs the herdr that is running it, and falls back to the one on PATH', () => {
  assert.equal(herdrBin({ HERDR_BIN_PATH: '/opt/herdr/bin/herdr' }), '/opt/herdr/bin/herdr');
  assert.equal(herdrBin({}), 'herdr');
});

test('with nothing configured, no repo is watched and no machine room is looked at', async () => {
  assert.deepEqual(watchedRepos({}), []);
  assert.deepEqual(watchedRepos({ AGENT_OFFICE_MERGE_REPOS: 'a/b, c/d' }), ['a/b', 'c/d']);
  const dir = mkdtempSync(path.join(os.tmpdir(), 'plugin-repos-'));
  try {
    const table = path.join(dir, 'projects.toml');
    writeFileSync(table, '[projects.app]\nname = "App"\nrepo = "/x/app"\ngithub = "org/app"\n');
    assert.deepEqual(watchedRepos({ AGENT_OFFICE_PROJECTS_TOML: table }), ['org/app']);
    assert.deepEqual(watchedRepos({ AGENT_OFFICE_PROJECTS_TOML: table, AGENT_OFFICE_MERGE_REPOS: 'a/b,org/app' }), ['a/b', 'org/app']);
  } finally {
    rmSync(dir, { recursive: true });
  }
  const prior = process.env.AGENT_OFFICE_ROOM_HOST;
  delete process.env.AGENT_OFFICE_ROOM_HOST;
  try {
    assert.equal(roomHost(), '');
    await assert.rejects(sshLook(), /AGENT_OFFICE_ROOM_HOST/);
  } finally {
    if (prior !== undefined) process.env.AGENT_OFFICE_ROOM_HOST = prior;
  }
});

test('`status` from the real entry point says the office is down, with exit code 1, when nothing answers', () => {
  const r = spawnSync('node', [path.join(root, 'scripts/herdr-plugin.mjs'), 'status'], { encoding: 'utf8', env: { ...process.env, PORT: '1' } });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /not answering on http:\/\/127\.0\.0\.1:1/);
  const bad = spawnSync('node', [path.join(root, 'scripts/herdr-plugin.mjs'), 'nope'], { encoding: 'utf8' });
  assert.equal(bad.status, 2);
});

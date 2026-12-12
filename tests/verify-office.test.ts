import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startInstance, stopInstance } from '../scripts/verify-office/instances.mjs';
import { COUNSELOR_PATH } from '../src/shared/counselor.js';

test('a verification counselor opens with a greeting, thinks, and answers through the real routes', async () => {
  let entry;
  try {
    entry = await startInstance({ features: { counselor: true, counselorName: 'Teacher Lu', owl: true } });
    const said = async (after?: string) => {
      const response = await fetch(entry.base + COUNSELOR_PATH.said + (after === undefined ? '' : `?after=${encodeURIComponent(after)}`));
      assert.equal(response.status, 200);
      return response.json();
    };
    const greeting = await said();
    assert.equal(greeting.ok, true);
    assert.equal(greeting.text, '你好，我在。想聊些什么？');
    assert.equal(greeting.thinking, false);
    const thinkingRequest = said(greeting.key);
    const start = Date.now();
    const sent = await fetch(entry.base + COUNSELOR_PATH.say, {
      method: 'POST', headers: { origin: entry.base, 'content-type': 'application/json' },
      body: JSON.stringify({ text: '今天有点累。' }),
    });
    assert.equal(sent.status, 200);
    assert.deepEqual(await sent.json(), { ok: true });
    const thinking = await thinkingRequest;
    assert.equal(thinking.asked, '今天有点累。');
    assert.equal(thinking.thinking, true);
    assert.notEqual(thinking.key, greeting.key);
    const reply = await said(thinking.key);
    assert.equal(reply.text, '我在，慢慢说。');
    assert.equal(reply.asked, '今天有点累。');
    assert.equal(reply.thinking, false);
    assert.ok(Date.now() - start >= 1000, 'reply must be delayed so the thinking indicator can appear');
    assert.notEqual(reply.key, thinking.key);
    const invalid = await fetch(entry.base + COUNSELOR_PATH.say, {
      method: 'POST', headers: { origin: entry.base, 'content-type': 'application/json' },
      body: JSON.stringify({ text: ' ' }),
    });
    assert.equal(invalid.status, 400);
    assert.deepEqual(await invalid.json(), { ok: false, error: 'empty' });
  } finally {
    if (entry) {
      const cleanup = await stopInstance(entry.port);
      assert.equal(cleanup.processGone, true);
      assert.equal(cleanup.portFree, true);
      assert.equal(cleanup.homeRemoved, true);
    }
  }
});

test('a verification instance inherits runtime libraries without office settings', { skip: process.platform !== 'linux' }, async () => {
  const previousLibraries = process.env.LD_LIBRARY_PATH;
  const previousPassword = process.env.AGENT_OFFICE_PASSWORD;
  const libraries = ['/tmp/verify-runtime-libraries', previousLibraries].filter(Boolean).join(':');
  process.env.LD_LIBRARY_PATH = libraries;
  process.env.AGENT_OFFICE_PASSWORD = 'verification-must-not-inherit-this';
  let entry;
  try {
    entry = await startInstance();
    const childEnv = Object.fromEntries(readFileSync(`/proc/${entry.pid}/environ`, 'utf8').split('\0').filter(Boolean).map((line) => {
      const equal = line.indexOf('=');
      return [line.slice(0, equal), line.slice(equal + 1)];
    }));
    assert.equal(childEnv.LD_LIBRARY_PATH, libraries);
    assert.equal(childEnv.AGENT_OFFICE_PASSWORD, undefined);
    const response = await fetch(entry.base);
    assert.equal(response.status, 200);
    assert.match(await response.text(), /<html/);
  } finally {
    if (previousLibraries === undefined) delete process.env.LD_LIBRARY_PATH;
    else process.env.LD_LIBRARY_PATH = previousLibraries;
    if (previousPassword === undefined) delete process.env.AGENT_OFFICE_PASSWORD;
    else process.env.AGENT_OFFICE_PASSWORD = previousPassword;
    if (entry) {
      const cleanup = await stopInstance(entry.port);
      assert.equal(cleanup.processGone, true);
      assert.equal(cleanup.portFree, true);
      assert.equal(cleanup.homeRemoved, true);
    }
  }
});

test('a verification instance finds none of the keys kept in your home folder or keychain', async () => {
  // A home folder holding a Linear key where the office looks for one (and, on a Mac, the keychain the same
  // home leads to): the instance has to come up without it.
  const realHome = process.env.HOME;
  const home = mkdtempSync(path.join(os.tmpdir(), 'verify-office-real-home-'));
  mkdirSync(path.join(home, '.config/agent-office'), { recursive: true });
  writeFileSync(path.join(home, '.config/agent-office/linear-api-key'), 'verify-fake-linear-key-0000\n', { mode: 0o600 });
  process.env.HOME = home;
  let entry;
  try {
    entry = await startInstance();
    // The whiteboards look for the Linear key the first time a page asks for one.
    const board = await fetch(`${entry.base}/linear/board?floor=herdr-all`);
    assert.equal(board.status, 200);
    await board.text();
    await new Promise((r) => setTimeout(r, 1000));
    const log = readFileSync(entry.log, 'utf8');
    assert.doesNotMatch(log, /read with the key from/);
    assert.doesNotMatch(log, /keychain/i);
  } finally {
    process.env.HOME = realHome;
    rmSync(home, { recursive: true, force: true });
    if (entry) await stopInstance(entry.port);
  }
});

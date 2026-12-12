// The lobby's coin jar and capsule machine (shared/gacha.ts, server/gacha.ts, ws/handlers/gacha.ts), on a real herdr
// office with its LAN visitor entrance, herdr and gh faked: a merge the office celebrates drops one coin in the jar,
// once, and a restart neither loses it nor pays for that merge again; only the boss draws, only with enough coins,
// and pays for it; friends and visitors can't; the dressing room takes only what has been won, from anyone, while
// what someone already has on stays on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { loadConfig } from '../src/server/config.js';
import { startServer } from '../src/server/server.js';
import { CoinBank } from '../src/server/gacha.js';
import { PRESS_EVERY_MS } from '../src/server/ws/handlers/gacha.js';
import { GACHA_PRICE, PRIZES, STARTER_LOOKS } from '../src/shared/gacha.js';
import { NO_FEATURES } from '../src/shared/features.js';

const freePort = () => new Promise<number>((resolve) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => { const port = (s.address() as net.AddressInfo).port; s.close(() => resolve(port)); });
});
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(what: string, fn: () => boolean, ms = 4000) {
  const end = Date.now() + ms;
  while (!fn() && Date.now() < end) await wait(10);
  assert.ok(fn(), `expected ${what}`);
}
const pr = (number: number) => ({ number, title: `新增：第 ${number} 个`, headRefName: `feat/n${number}`, mergedAt: `2026-10-0${Math.min(number, 9)}T00:00:00Z`, url: `u${number}` });
/** How long the merge watch waits between asking gh (ms), here. */
const POLL = 120;

/**
 * A home for a herdr office: its gh answers what `merge()` last wrote (PR 1, history, to begin with), and its
 * coin jar starts as `jar` says, when given. `start()` opens an office there, again after a restart; `looked()`
 * waits until the office has read gh's answer twice more, so the first of them is in hand.
 */
function home(t: test.TestContext, jar?: object) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'office-gacha-'));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const repo = path.join(dir, 'repo');
  mkdirSync(repo);
  execFileSync('git', ['init', '-q', repo]);
  const merged = path.join(dir, 'merged.json');
  const merge = (...numbers: number[]) => writeFileSync(merged, JSON.stringify(numbers.map(pr)));
  merge(1);
  const gh = path.join(dir, 'gh');
  // The merged-pull-request question is logged once its answer is read: other parts of the office ask gh too.
  const asked = path.join(dir, 'asked.log');
  writeFileSync(gh, `#!/bin/sh\ncase "$*" in\n  *merged*) out=$(cat ${JSON.stringify(merged)}); echo x >> ${JSON.stringify(asked)}; printf '%s' "$out" ;;\n  *) echo '[]' ;;\nesac\n`);
  chmodSync(gh, 0o755);
  const answers = () => {
    try {
      return readFileSync(asked, 'utf8').length / 2;
    } catch {
      return 0;
    }
  };
  const looked = async () => {
    const from = answers();
    await until('the office to ask gh', () => answers() >= from + 2);
  };
  const saved = { gh: process.env.AGENT_OFFICE_GH, repos: process.env.AGENT_OFFICE_MERGE_REPOS, poll: process.env.AGENT_OFFICE_MERGE_POLL_MS, lands: process.env.AGENT_OFFICE_LANDINGS_POLL_MS, settle: process.env.AGENT_OFFICE_LANDING_SETTLE_MS };
  Object.assign(process.env, { AGENT_OFFICE_GH: gh, AGENT_OFFICE_MERGE_REPOS: 'acme/repo', AGENT_OFFICE_MERGE_POLL_MS: String(POLL), AGENT_OFFICE_LANDINGS_POLL_MS: String(POLL), AGENT_OFFICE_LANDING_SETTLE_MS: '0' });
  t.after(() => {
    for (const [k, v] of [['AGENT_OFFICE_GH', saved.gh], ['AGENT_OFFICE_MERGE_REPOS', saved.repos], ['AGENT_OFFICE_MERGE_POLL_MS', saved.poll], ['AGENT_OFFICE_LANDINGS_POLL_MS', saved.lands], ['AGENT_OFFICE_LANDING_SETTLE_MS', saved.settle]] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
  const dataDir = path.join(dir, 'state', '.agent-office');
  if (jar) {
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(path.join(dataDir, 'gacha.json'), JSON.stringify(jar));
  }
  const ports = Promise.all([freePort(), freePort()]);
  async function start() {
    const [port, lanPort] = await ports;
    const cfg = loadConfig(['--home', path.join(dir, 'state'), '--port', String(port), '--no-open']);
    cfg.source = 'herdr';
    const office = await startServer(cfg, {
      publicDir: path.join(dir, 'public'),
      lanVisitor: { port: lanPort },
      features: { ...NO_FEATURES, king: '老板' },
      herdr: {
        namer: null, pollMs: 100_000, projectsFile: path.join(dir, 'none.toml'), eventsFile: path.join(dir, 'none.jsonl'),
        details: { book: path.join(dir, 'none.json'), roots: [dir], session: async () => undefined },
        run: async (args) => {
          if (args[0] === 'agent') return JSON.stringify({ result: { agents: [{ pane_id: 'w1:dev', workspace_id: 'w1', name: 'dev', agent: 'claude', agent_status: 'working', cwd: repo }] } });
          if (args[0] === 'workspace') return JSON.stringify({ result: { workspaces: [{ workspace_id: 'w1', label: 'repo' }] } });
          if (args[0] === 'tab') return JSON.stringify({ result: { tabs: [] } });
          return '';
        },
        act: async () => ({ ok: false, out: 'no pane actions here' }),
      },
    });
    let open = true;
    const shutdown = async () => {
      if (!open) return;
      open = false;
      office.shutdown();
      await wait(200);
    };
    t.after(shutdown);
    return { office, port, lanPort, shutdown };
  }
  /** scripts/land.py's line for a landing that went live, in the landing log beside the office's data (its home). */
  const land = (commit: string, branch: string) => {
    mkdirSync(path.dirname(dataDir), { recursive: true });
    appendFileSync(path.join(path.dirname(dataDir), 'landed.jsonl'), JSON.stringify({ branch, commit: commit.repeat(40).slice(0, 40), at: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), repo: 'acme/repo' }) + '\n');
  };
  return { dir, dataDir, merge, land, start, looked, jar: () => JSON.parse(readFileSync(path.join(dataDir, 'gacha.json'), 'utf8')) };
}

/** Someone in the lobby: the boss's own page on this machine (no cookie), a signed-in friend's, or a LAN visitor's. */
async function socket(t: test.TestContext, port: number, { cookie = '', query = '', floor = 'herdr-all' } = {}) {
  const origin = `http://127.0.0.1:${port}`;
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?floor=${encodeURIComponent(floor)}${query}`, { origin, headers: cookie ? { cookie } : {} });
  const inbox: any[] = [];
  // When each message came in, kept beside it: whole messages are compared as they came.
  const arrived = new WeakMap<object, number>();
  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());
    arrived.set(msg, Date.now());
    inbox.push(msg);
  });
  t.after(() => ws.terminate());
  await until('the welcome', () => inbox.some((m) => m.t === 'welcome'));
  /** Sends `msg`, then a ping, and waits for its pong: whatever `msg` led to has been sent by then. */
  const send = async (msg: object) => {
    const at = Math.random();
    ws.send(JSON.stringify(msg));
    ws.send(JSON.stringify({ t: 'ping', at }));
    await until(`an answer to ${JSON.stringify(msg)}`, () => inbox.some((m) => m.t === 'pong' && m.at === at));
  };
  const welcome = inbox.find((m) => m.t === 'welcome');
  return { inbox, send, welcome, id: welcome.you as string, of: (t: string) => inbox.filter((m) => m.t === t), arrived: (msg: object) => arrived.get(msg)! };
}

/** A friend: a member's account of their own, signed in. */
async function friend(t: test.TestContext, office: Awaited<ReturnType<ReturnType<typeof home>['start']>>) {
  const invite = office.office.accounts.invite('fixture', 'member', 'Friend');
  assert.notEqual(typeof invite, 'string');
  await office.office.accounts.join((invite as { token: string }).token, 'Friend', 'gacha-test-only');
  const base = `http://127.0.0.1:${office.port}`;
  const login = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Friend', password: 'gacha-test-only' }) });
  assert.equal(login.status, 200);
  return socket(t, office.port, { cookie: login.headers.get('set-cookie')!.split(';')[0] });
}

test('a merged pull request drops one coin in the jar, once, and a restart keeps it without paying for that merge again', async (t) => {
  const h = home(t);
  let o = await h.start();
  let boss = await socket(t, o.port);
  assert.deepEqual(boss.welcome.gacha, { coins: 0, earned: 0, won: [] }, 'what was merged before the office looked is history');
  assert.deepEqual(boss.of('gacha.you'), [{ t: 'gacha.you', draw: true }], "the office's own page is the boss's");

  await h.looked();
  h.merge(1, 2);
  await until('the coin', () => boss.of('gacha.coins').length > 0);
  assert.deepEqual(boss.of('gacha.coins'), [{ t: 'gacha.coins', coins: 1, earned: 1, won: [], dropped: true }]);
  assert.ok(boss.of('merge.celebrate').some((m) => m.number === 2), 'the same merge the banner flies for');
  // The merge watch keeps seeing it: still the one coin.
  await wait(POLL * 4);
  assert.equal(boss.of('gacha.coins').length, 1);
  assert.deepEqual({ ...h.jar(), landedLines: undefined }, { coins: 1, earned: 1, won: [], paid: ['acme/repo#2', 'pr@acme/repo@feat/n2'], landedLines: undefined });

  // Restarted, the office's first look at gh doesn't have PR 2 (a short answer), its next one does: the banner flies
  // for it again, but it was paid for before the restart.
  await o.shutdown();
  h.merge(1);
  o = await h.start();
  boss = await socket(t, o.port);
  assert.deepEqual(boss.welcome.gacha, { coins: 1, earned: 1, won: [] }, 'the jar outlives the restart');
  await h.looked();
  h.merge(1, 2);
  await until('the banner again', () => boss.of('merge.celebrate').some((m) => m.number === 2));
  await wait(POLL * 3);
  assert.deepEqual(boss.of('gacha.coins'), [], 'no second coin for PR 2');
  assert.equal(h.jar().coins, 1);

  // A new one after the restart is a coin like any other.
  h.merge(1, 2, 3);
  await until('the coin for PR 3', () => boss.of('gacha.coins').length > 0);
  assert.deepEqual(boss.of('gacha.coins'), [{ t: 'gacha.coins', coins: 2, earned: 2, won: [], dropped: true }]);
});

test('a landing that went live drops one coin, once per commit, restart or not; a landing and a merged pull request of one branch drop one between them', async (t) => {
  const h = home(t);
  // What was landed before the office ever kept a jar is history.
  h.land('a', 'feat/old');
  let o = await h.start();
  let boss = await socket(t, o.port);
  await wait(POLL * 4);
  assert.deepEqual(boss.of('gacha.coins'), [], 'the landing log before the jar is history');

  // A landing: one coin, the coin dropping in.
  h.land('b', 'feat/n2');
  await until('the landing coin', () => boss.of('gacha.coins').length === 1);
  assert.deepEqual(boss.of('gacha.coins')[0], { t: 'gacha.coins', coins: 1, earned: 1, won: [], dropped: true });
  // The same commit again (land.py run twice for it, or the line copied): nothing more.
  h.land('b', 'feat/n2');
  await wait(POLL * 4);
  assert.equal(boss.of('gacha.coins').length, 1, 'one coin a commit');
  // The landed branch's pull request merges after: neither a second banner nor a second coin.
  await h.looked();
  h.merge(1, 2);
  await wait(POLL * 4);
  assert.equal(boss.of('merge.celebrate').filter((m) => m.branch === 'feat/n2').length, 1);
  assert.equal(boss.of('gacha.coins').length, 1, 'a landed branch merged as a pull request is still one coin');
  // The other way round: PR 3 merges first, then its branch lands.
  h.merge(1, 2, 3);
  await until('the coin for PR 3', () => boss.of('gacha.coins').length === 2);
  h.land('c', 'feat/n3');
  await wait(POLL * 4);
  assert.equal(boss.of('gacha.coins').length, 2, 'a merged branch landed after is still one coin');
  // Broken lines are skipped; a line still being written waits for its newline; another branch's landing is a coin.
  const log = path.join(path.dirname(h.dataDir), 'landed.jsonl');
  appendFileSync(log, '{ not json\n{"branch":"feat/x","commit":"not a commit","at":"2026-10-06T00:00:00Z"}\n{"branch":"feat/other","commit":"' + 'd'.repeat(40));
  await wait(POLL * 4);
  assert.equal(boss.of('gacha.coins').length, 2, 'half a line is no landing yet');
  appendFileSync(log, '","repo":"acme/repo"}\n');
  await until('the coin for another landing', () => boss.of('gacha.coins').length === 3);
  assert.equal(boss.of('gacha.coins')[2].coins, 3);

  // Restarted: the jar as it was, and nothing in the log paid again.
  await o.shutdown();
  o = await h.start();
  boss = await socket(t, o.port);
  assert.deepEqual(boss.welcome.gacha, { coins: 3, earned: 3, won: [] });
  await wait(POLL * 4);
  assert.deepEqual(boss.of('gacha.coins'), [], 'no landing paid twice after a restart');
  assert.equal(h.jar().coins, 3);
});

test('a new landing reaches every page as a title banner and rings the project gong without a PR number; old lines use the branch', async (t) => {
  const h = home(t);
  h.land('a', 'feat/old');
  const o = await h.start();
  const boss = await socket(t, o.port);
  await wait(POLL * 3);
  assert.equal(boss.of('merge.celebrate').length, 0, 'history is not replayed');
  await until('the project floor', () => [...boss.welcome.floors, ...boss.of('floors').flatMap((m) => m.floors)].some((f: { id: string }) => f.id.startsWith('herdr-project-')));
  const projectId = [...boss.welcome.floors, ...boss.of('floors').flatMap((m) => m.floors)].find((f: { id: string }) => f.id.startsWith('herdr-project-')).id;
  const colleague = await socket(t, o.port, { floor: projectId });
  const log = path.join(path.dirname(h.dataDir), 'landed.jsonl');
  appendFileSync(log, JSON.stringify({ branch: 'feat/repo', commit: 'b'.repeat(40), repo: 'acme/repo', at: new Date().toISOString(), title: '新增：荣誉墙上线' }) + '\n');
  await until('the landing banner', () => boss.of('merge.celebrate').length === 1);
  assert.equal(boss.of('merge.celebrate')[0].number, undefined);
  assert.equal(boss.of('merge.celebrate')[0].title, '荣誉墙上线');
  await until('the landing gong', () => colleague.of('gong').length === 1);
  assert.deepEqual(colleague.of('gong')[0], { t: 'gong', why: 'merged' });
  await until('the honor wall', () => boss.of('honor.wall').some((m) => m.wall.total >= 2 && m.wall.weeks[0].top));
  h.land('c', 'feat/legacy');
  await until('the legacy banner', () => boss.of('merge.celebrate').length === 2);
  assert.equal(boss.of('merge.celebrate')[1].title, 'feat/legacy');
});

test('a landing written as the office comes back up waits for the open pages to reload before it celebrates', async (t) => {
  const h = home(t);
  const SETTLE = 3000;
  process.env.AGENT_OFFICE_LANDING_SETTLE_MS = String(SETTLE);
  // The office starts its clock somewhere inside start(), so never before this: the banner may not come any sooner
  // than SETTLE after it, however long the start, the page or the landing line take on a busy machine. A timer can
  // fire a little early by the wall clock (it counts from the event loop's last look at it), hence SLACK.
  const SLACK = 100;
  const before = Date.now();
  const o = await h.start();
  const boss = await socket(t, o.port);
  // scripts/land.py writes its line once the restarted office answers: the pages are reloading right then.
  h.land('e', 'feat/live');
  if (Date.now() >= before + SETTLE - SLACK - POLL) t.diagnostic('the office took too long to start for this run to show the wait');
  await until('the landing banner', () => boss.of('merge.celebrate').length === 1, SETTLE + 3000);
  const [banner] = boss.of('merge.celebrate');
  assert.equal(banner.branch, 'feat/live');
  assert.ok(boss.arrived(banner) >= before + SETTLE - SLACK, `not while the pages are reloading: ${boss.arrived(banner) - before}ms after the start`);
});

test('only the boss draws, only with enough coins, and pays for it; friends and LAN visitors cannot draw', async (t) => {
  const h = home(t, { coins: GACHA_PRICE - 1, earned: GACHA_PRICE - 1, won: [], paid: [] });
  const o = await h.start();
  const boss = await socket(t, o.port);
  const pal = await friend(t, o);
  const guest = await socket(t, o.lanPort);
  assert.equal(guest.welcome.me.visitor, true);
  assert.deepEqual(pal.of('gacha.you'), [{ t: 'gacha.you', draw: false }], 'a friend may not draw');
  assert.deepEqual(guest.of('gacha.you'), [], "a visitor isn't even told");
  assert.deepEqual(guest.welcome.gacha, { coins: GACHA_PRICE - 1, earned: GACHA_PRICE - 1, won: [] }, 'a visitor sees the jar');

  // One coin short: the boss is told how many, and the jar stays as it was.
  await boss.send({ t: 'gacha.draw' });
  assert.deepEqual(boss.of('toast').map((m) => [m.text, m.args]), [['{0} more coins to draw', ['1']]]);
  assert.deepEqual(boss.of('gacha.drawn'), []);

  await h.looked();
  h.merge(1, 2);
  await until('the coin', () => guest.of('gacha.coins').length > 0);
  assert.deepEqual(guest.of('gacha.coins'), [{ t: 'gacha.coins', coins: GACHA_PRICE, earned: GACHA_PRICE, won: [], dropped: true }], 'visitors see the jar fill too');

  // Enough coins now, but not theirs: the friend is told, the visitor's draw goes nowhere.
  await pal.send({ t: 'gacha.draw' });
  assert.deepEqual(pal.of('toast').map((m) => m.text), ['Boss only']);
  await guest.send({ t: 'gacha.draw' });
  assert.deepEqual([...boss.of('gacha.drawn'), ...guest.of('gacha.drawn')], []);
  assert.equal(h.jar().coins, GACHA_PRICE);

  // The boss draws (a page's presses are answered one in PRESS_EVERY_MS): everyone in the lobby sees the machine
  // turn, the jar pays for it, and the prize is the office's.
  await wait(PRESS_EVERY_MS);
  await boss.send({ t: 'gacha.draw' });
  const [drawn] = boss.of('gacha.drawn');
  assert.ok(drawn && Object.hasOwn(PRIZES, drawn.prize) && drawn.rarity === PRIZES[drawn.prize as keyof typeof PRIZES], JSON.stringify(drawn));
  assert.equal(drawn.by, boss.welcome.peers.find((p: any) => p.id === boss.id).name);
  await until('the visitor sees the draw', () => guest.of('gacha.drawn').length === 1);
  assert.deepEqual(guest.of('gacha.drawn')[0], { t: 'gacha.drawn', by: drawn.by, prize: drawn.prize, rarity: drawn.rarity });
  await until('the jar after the draw', () => guest.of('gacha.coins').length === 2);
  assert.deepEqual(guest.of('gacha.coins')[1], { t: 'gacha.coins', coins: 0, earned: GACHA_PRICE, won: [drawn.prize] });
  assert.deepEqual({ ...h.jar(), landedLines: undefined }, { coins: 0, earned: GACHA_PRICE, won: [drawn.prize], paid: ['acme/repo#2', 'pr@acme/repo@feat/n2'], landedLines: undefined });
});

test('the dressing room takes only what the machine has given, from anyone, and what someone has on stays on', async (t) => {
  const h = home(t, { coins: 0, earned: 0, won: ['dj'], paid: [] });
  const o = await h.start();
  // The boss comes back in what this browser last had on: the Santa suit and a top hat, neither won yet.
  const boss = await socket(t, o.port, { query: `&suit=santa&wear=${encodeURIComponent(JSON.stringify({ head: 'top-hat' }))}` });
  const lookOf = (who: { id: string; welcome: any; inbox: any[] }) => {
    const updates = who.inbox.filter((m) => m.t === 'peer.update' && m.peer.id === who.id);
    return (updates.at(-1)?.peer ?? who.welcome.peers.find((p: any) => p.id === who.id)).look;
  };
  const dress = (who: Awaited<ReturnType<typeof socket>>, look: object) => who.send({ t: 'profile', name: '老板', color: '#4f86f7', look: { skin: 0, hair: 0, style: 0, ...look } });
  assert.equal(lookOf(boss).suit, 'santa', 'what someone comes in wearing stays on');
  await dress(boss, { suit: 'santa', wear: { head: 'top-hat' } });
  assert.deepEqual([lookOf(boss).suit, lookOf(boss).wear], ['santa', { head: 'top-hat' }], 'and stays on when the look is sent again');

  // Something not won, in place of what they have on: refused, the suit stays; the hat comes off, as asked.
  await dress(boss, { suit: 'doctor' });
  assert.deepEqual([lookOf(boss).suit, lookOf(boss).wear], ['santa', undefined]);
  // A starter look goes on; once off, the Santa suit and the top hat can't go back on.
  await dress(boss, { suit: 'bathrobe' });
  assert.equal(lookOf(boss).suit, 'bathrobe');
  await dress(boss, { suit: 'santa', wear: { head: 'top-hat', face: 'goggles' } });
  assert.deepEqual([lookOf(boss).suit, lookOf(boss).wear], ['bathrobe', { face: 'goggles' }]);
  // What the machine has given goes on.
  await dress(boss, { suit: 'dj', wear: { head: 'party-hat' } });
  assert.deepEqual([lookOf(boss).suit, lookOf(boss).wear], ['dj', { head: 'party-hat' }]);

  // A LAN visitor dresses from the same wardrobe: what's won, yes; what isn't, no.
  const guest = await socket(t, o.lanPort);
  await dress(guest, { suit: 'doctor', wear: { head: 'knight-helmet', handR: 'sword' } });
  assert.deepEqual([lookOf(guest).suit, lookOf(guest).wear], [undefined, undefined]);
  await dress(guest, { suit: 'dj', wear: { handL: 'beer-mug' } });
  assert.deepEqual([lookOf(guest).suit, lookOf(guest).wear], ['dj', { handL: 'beer-mug' }]);
  assert.ok(STARTER_LOOKS.includes('beer-mug'));
});

test('the jar file: a broken one is an empty jar, an edited one is cleaned, and every draw is something new until none are left', (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'office-gacha-bank-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'gacha.json');
  writeFileSync(file, '{ not json');
  assert.deepEqual(new CoinBank(dir).view(), { coins: 0, earned: 0, won: [] });
  writeFileSync(file, JSON.stringify({ coins: -5, earned: 'lots', won: ['dj', 'constructor', 'king', 'nope', 'dj'], paid: ['a/b#1', 'not a merge', 42, 'a/b#1'] }));
  const bank = new CoinBank(dir);
  assert.deepEqual(bank.view(), { coins: 0, earned: 0, won: ['dj'] }, 'only prizes, each once, and no coins out of nothing');
  assert.equal(bank.pay('a/b#1'), false, 'a merge paid for before');
  assert.equal(bank.pay('a/b#2'), true);
  assert.equal(bank.pay('a/b#2'), false);
  assert.equal(bank.pay('../x#3'), false, 'not a merge');

  // Coins for every prize left, and then some: each draw a new prize, then none, and nothing taken for it.
  const left = Object.keys(PRIZES).length - 1;
  for (let i = 0; i < left * GACHA_PRICE + 2; i++) bank.pay(`a/b#${100 + i}`);
  const prizes = new Set(['dj']);
  for (let i = 0; i < left; i++) {
    const got = bank.draw();
    assert.ok(!('error' in got), JSON.stringify(got));
    assert.ok(!prizes.has(got.prize), `${got.prize} twice`);
    prizes.add(got.prize);
  }
  const coins = bank.view().coins;
  assert.deepEqual(bank.draw(), { error: 'empty' });
  assert.equal(bank.view().coins, coins, 'an empty machine takes nothing');
  assert.equal(new CoinBank(dir).view().won.length, Object.keys(PRIZES).length, 'and it is all saved');
});

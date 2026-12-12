import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { FEATURES_GLOBAL, NO_FEATURES, featuresFromEnv, parseFeatures, withFeatures, type OfficeFeatures } from '../src/shared/features.js';
import { BALATRO_PATH, BALATRO_WEB } from '../src/shared/bossoffice.js';
import { MAILBOX_PATH } from '../src/shared/mailbox.js';
import { routes, routesFor } from '../src/server/http/routes/index.js';
import { gated } from '../src/client/world/office/fixture.js';
import { loadConfig } from '../src/server/config.js';
import { startServer } from '../src/server/server.js';

const ALL: OfficeFeatures = { bossHerdr: true, bossOffice: true, serverRoom: true, projector: true, meetingRoom: true, doraemon: true, king: 'Demo Boss', owl: true, owlName: '', mailbox: true, dogPack: true, pingAssets: false, robot: true, counselor: true, counselorName: '', workBoards: true, guardPersonal: false };

test('every personal part is off unless its own setting is there', () => {
  assert.deepEqual(featuresFromEnv({}), NO_FEATURES);
  assert.deepEqual(featuresFromEnv({ AGENT_OFFICE_BOSS_OFFICE: '0', AGENT_OFFICE_ROOM_HOST: '  ', AGENT_OFFICE_BRIEFING_DIR: '', AGENT_OFFICE_DORAEMON: '0' }), NO_FEATURES);
  assert.deepEqual(featuresFromEnv({ AGENT_OFFICE_BOSS_OFFICE: '1' }), { ...NO_FEATURES, bossOffice: true });
  assert.deepEqual(featuresFromEnv({ AGENT_OFFICE_BOSS_OFFICE: 'true' }), { ...NO_FEATURES, bossOffice: true });
  assert.deepEqual(featuresFromEnv({ AGENT_OFFICE_ROOM_HOST: 'room-box' }), { ...NO_FEATURES, serverRoom: true });
  assert.deepEqual(featuresFromEnv({ AGENT_OFFICE_BRIEFING_DIR: '/films' }), { ...NO_FEATURES, projector: true });
  assert.deepEqual(featuresFromEnv({ AGENT_OFFICE_OWL: '1' }), { ...NO_FEATURES, owl: true });
  assert.deepEqual(featuresFromEnv({ AGENT_OFFICE_OWL: '0' }), NO_FEATURES);
  // The letter slot types into the pane the owl stands for, so it needs the owl as well as its own setting, and the
  // dispatcher machine it's on, which isn't put up (DISPATCHER_MACHINE, see tests/dispatcher-machine.test.ts).
  assert.deepEqual(featuresFromEnv({ AGENT_OFFICE_MAILBOX: '1' }), NO_FEATURES);
  assert.deepEqual(featuresFromEnv({ AGENT_OFFICE_OWL: '1', AGENT_OFFICE_MAILBOX: '1' }), { ...NO_FEATURES, owl: true });
  assert.deepEqual(featuresFromEnv({ AGENT_OFFICE_OWL: '1', AGENT_OFFICE_MAILBOX: '0' }), { ...NO_FEATURES, owl: true });
  assert.deepEqual(featuresFromEnv({ AGENT_OFFICE_DORAEMON: '1' }), { ...NO_FEATURES, doraemon: true });
  // The meeting room's reviews need the task folders and one of the two files that say which pane was sent which brief.
  // The task folders alone turn on the work boards (shared/workboards.ts), and not the meeting room.
  assert.deepEqual(featuresFromEnv({ AGENT_OFFICE_TASK_ROOTS: '/tasks' }), { ...NO_FEATURES, workBoards: true });
  assert.deepEqual(featuresFromEnv({ AGENT_OFFICE_TASK_ROOTS: '  ' }), NO_FEATURES);
  assert.deepEqual(featuresFromEnv({ AGENT_OFFICE_DISPATCH_BOOK: '/book.json', AGENT_OFFICE_DISPATCH_INBOX: '/inbox.jsonl' }), NO_FEATURES);
  assert.deepEqual(featuresFromEnv({ AGENT_OFFICE_TASK_ROOTS: '/tasks', AGENT_OFFICE_DISPATCH_BOOK: '/book.json' }), { ...NO_FEATURES, meetingRoom: true, workBoards: true });
  assert.deepEqual(featuresFromEnv({ AGENT_OFFICE_TASK_ROOTS: '/tasks', AGENT_OFFICE_DISPATCH_INBOX: '/inbox.jsonl' }), { ...NO_FEATURES, meetingRoom: true, workBoards: true });
  assert.deepEqual(featuresFromEnv({ AGENT_OFFICE_BOSS_HERDR: '1', AGENT_OFFICE_BOSS_OFFICE: '1', AGENT_OFFICE_ROOM_HOST: 'h', AGENT_OFFICE_BRIEFING_DIR: '/f', AGENT_OFFICE_TASK_ROOTS: '/t', AGENT_OFFICE_DISPATCH_BOOK: '/b', AGENT_OFFICE_DORAEMON: 'on', AGENT_OFFICE_KING: 'Demo Boss', AGENT_OFFICE_OWL: 'yes', AGENT_OFFICE_MAILBOX: '1', AGENT_OFFICE_DOG_PACK: '1', AGENT_OFFICE_ROBOT: '1', AGENT_OFFICE_COUNSELOR: '1' }), { ...ALL, mailbox: false });
  assert.deepEqual(featuresFromEnv({ AGENT_OFFICE_KING: ' Demo Boss ' }), { ...NO_FEATURES, king: 'Demo Boss' });
  assert.deepEqual(featuresFromEnv({ AGENT_OFFICE_KING: '   ' }), NO_FEATURES);
  // The owl's name: the page's own word unless the office says another.
  assert.deepEqual(featuresFromEnv({ AGENT_OFFICE_OWL: '1', AGENT_OFFICE_OWL_NAME: ' 小白 ' }), { ...NO_FEATURES, owl: true, owlName: '小白' });
  assert.deepEqual(featuresFromEnv({ AGENT_OFFICE_OWL: '1' }).owlName, '');
  assert.deepEqual(featuresFromEnv({ AGENT_OFFICE_COUNSELOR: '1', AGENT_OFFICE_COUNSELOR_NAME: ' 老师 ', AGENT_OFFICE_COUNSELOR_AGENT: 'x', AGENT_OFFICE_COUNSELOR_TRANSCRIPTS: '/tmp/x' }), { ...NO_FEATURES, counselor: true, counselorName: '老师' });
  assert.deepEqual(featuresFromEnv({ AGENT_OFFICE_COUNSELOR_NAME: '老师' }).counselor, false);
});

test('personal security needs the explicit look setting, including on the served page', () => {
  assert.equal(featuresFromEnv({}).guardPersonal, false);
  for (const value of ['generic', 'true', '1', 'unknown']) assert.equal(featuresFromEnv({ AGENT_OFFICE_GUARD_LOOK: value }).guardPersonal, false);
  const personal = featuresFromEnv({ AGENT_OFFICE_GUARD_LOOK: 'personal' });
  assert.equal(personal.guardPersonal, true);
  assert.equal(parseFeatures({ guardPersonal: 'true' }).guardPersonal, false);
  assert.equal(parseFeatures(personal).guardPersonal, true);
  assert.match(withFeatures('<head></head>', personal), /"guardPersonal":true/);
});

test('the page takes only an explicit true for each part, and no word at all means off', () => {
  assert.deepEqual(parseFeatures(undefined), NO_FEATURES);
  assert.deepEqual(parseFeatures('yes'), NO_FEATURES);
  assert.deepEqual(parseFeatures({ bossOffice: 'true', serverRoom: 1, projector: null, meetingRoom: 'on', doraemon: 'yes' }), NO_FEATURES);
  assert.deepEqual(parseFeatures({ bossOffice: true, serverRoom: false, extra: true }), { ...NO_FEATURES, bossOffice: true });
  assert.deepEqual(parseFeatures({ king: 42 }), NO_FEATURES);
  assert.deepEqual(parseFeatures({ king: 'x'.repeat(40) }), { ...NO_FEATURES, king: 'x'.repeat(24) });
  assert.deepEqual(parseFeatures({ owlName: 7 }), NO_FEATURES);
  assert.deepEqual(parseFeatures({ owlName: 'y'.repeat(40) }), { ...NO_FEATURES, owlName: 'y'.repeat(24) });
});

test('a crowned name can\'t close the script tag it is written into', () => {
  const page = withFeatures('<head></head>', { ...NO_FEATURES, king: '</script><b>' });
  assert.equal(page.match(/<\/script>/g)?.length, 1, page);
  assert.ok(page.includes('"king":"\\u003c/script>\\u003cb>"'), page);
});

test('the features go in the head of the page, or in front of a page with none', () => {
  const tag = `<script>window.${FEATURES_GLOBAL}={"bossHerdr":false,"bossOffice":true,"serverRoom":false,"projector":false,"meetingRoom":false,"doraemon":false,"king":"","owl":false,"owlName":"","mailbox":false,"dogPack":false,"pingAssets":false,"robot":false,"counselor":false,"counselorName":"","workBoards":false,"guardPersonal":false};</script>`;
  assert.equal(withFeatures('<html><head><title>x</title></head></html>', { ...NO_FEATURES, bossOffice: true }), `<html><head>${tag}<title>x</title></head></html>`);
  assert.equal(withFeatures('<!doctype html><title>x</title>', { ...NO_FEATURES, bossOffice: true }), `${tag}<!doctype html><title>x</title>`);
  assert.ok(withFeatures('<header></header><head lang="en"></head>', NO_FEATURES).includes('<head lang="en"><script>'));
});

test('a part that is off builds nothing and gives the office no handle; one that is on is built as it was', () => {
  let built = 0;
  const part = (() => (built++, { handle: { projector: {} as never } })) as never;
  assert.deepEqual(gated(false, part)({} as never), {});
  assert.equal(built, 0);
  assert.deepEqual(Object.keys(gated(true, part)({} as never)), ['handle']);
  assert.equal(built, 1);
});

test('the Balatro routes are only registered when the boss\'s office is on', () => {
  const balatro = (list: typeof routes) => list.filter((r) => r.path === BALATRO_PATH || r.path === BALATRO_WEB.status || r.prefix === BALATRO_WEB.prefix);
  assert.equal(balatro(routesFor(NO_FEATURES)).length, 0);
  assert.equal(balatro(routesFor({ ...NO_FEATURES, serverRoom: true, projector: true, doraemon: true })).length, 0);
  assert.equal(balatro(routesFor({ ...NO_FEATURES, bossOffice: true })).length, 3);
  assert.equal(balatro(routes).length, 3);
});

test('the machine room and projector routes follow their own settings', () => {
  const paths = (f: OfficeFeatures) => routesFor(f).flatMap((r) => (r.path === undefined ? [r.prefix] : [r.path].flat()));
  assert.ok(!paths(NO_FEATURES).includes('/serverroom/status') && !paths(NO_FEATURES).includes('/projector/latest') && !paths(NO_FEATURES).includes('/projector/video/'));
  assert.ok(paths({ ...NO_FEATURES, serverRoom: true }).includes('/serverroom/status'));
  assert.ok(paths({ ...NO_FEATURES, projector: true }).includes('/projector/latest') && paths({ ...NO_FEATURES, projector: true }).includes('/projector/video/'));
  assert.ok(!paths(NO_FEATURES).includes('/meetings/room') && !paths(NO_FEATURES).includes('/meetings/doc'));
  assert.ok(paths({ ...NO_FEATURES, meetingRoom: true }).includes('/meetings/room') && paths({ ...NO_FEATURES, meetingRoom: true }).includes('/meetings/doc'));
  // The pages, sign-in and the rest are there either way.
  assert.ok(!paths(NO_FEATURES).includes(MAILBOX_PATH) && paths({ ...NO_FEATURES, owl: true, mailbox: true }).includes(MAILBOX_PATH));
  // GET /away is the one route that follows the environment instead (server/away/config.ts).
  const away = { AGENT_OFFICE_KING: 'Boss', AGENT_OFFICE_PRESENCE_FILE: '/nonexistent/away.json' };
  assert.equal(routesFor(NO_FEATURES, {}).length, routes.length - 19);
  assert.ok(!paths(NO_FEATURES).includes('/workboards') && paths({ ...NO_FEATURES, workBoards: true }).includes('/workboards'));
  assert.equal(routesFor(ALL, {}).length, routes.length - 1);
  assert.equal(routesFor(ALL, away).length, routes.length);
});

async function startOffice(t: test.TestContext, features: OfficeFeatures) {
  const home = mkdtempSync(path.join(os.tmpdir(), 'office-features-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const publicDir = path.join(home, 'public');
  const { mkdirSync } = await import('node:fs');
  mkdirSync(publicDir);
  writeFileSync(path.join(publicDir, 'index.html'), '<!doctype html><html><head><title>office</title></head><body></body></html>');
  const port = await new Promise<number>((resolve) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const p = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(p));
    });
  });
  const cfg = loadConfig(['--home', home, '--password', 'fixture', '--port', String(port)]);
  cfg.source = 'herdr';
  const office = await startServer(cfg, { publicDir, features, herdr: { pollMs: 100_000, eventsFile: path.join(home, 'events.jsonl'), run: async () => '' } });
  t.after(() => office.shutdown());
  return `http://127.0.0.1:${port}`;
}

test('on a real server the page says which parts are on, and an off part\'s paths answer 404', async (t) => {
  const off = await startOffice(t, NO_FEATURES);
  const page = await (await fetch(`${off}/`)).text();
  assert.ok(page.includes(`window.${FEATURES_GLOBAL}={"bossHerdr":false,"bossOffice":false,"serverRoom":false,"projector":false,"meetingRoom":false,"doraemon":false,"king":"","owl":false,"owlName":"","mailbox":false,"dogPack":false,"pingAssets":false,"robot":false,"counselor":false,"counselorName":"","workBoards":false,"guardPersonal":false};`), page);
  assert.equal((await fetch(`${off}${BALATRO_PATH}`, { method: 'POST' })).status, 404);
  assert.equal((await fetch(`${off}${BALATRO_WEB.status}`)).status, 404);
  assert.equal((await fetch(`${off}/serverroom/status`)).status, 404);
  assert.equal((await fetch(`${off}/projector/latest`)).status, 404);
  assert.equal((await fetch(`${off}/doraemon/timelapse/latest`)).status, 404);
  assert.equal((await fetch(`${off}/meetings/room`)).status, 404);
  assert.equal((await fetch(`${off}/meetings/doc?t=x`)).status, 404);
  assert.equal((await fetch(`${off}/workboards`)).status, 404);
  assert.equal((await fetch(`${off}${MAILBOX_PATH}`, { method: 'POST', headers: { origin: off, 'content-type': 'application/json' }, body: '{"text":"hi"}' })).status, 404);
  assert.equal((await fetch(`${off}/counselor/said`)).status, 404);

  const on = await startOffice(t, ALL);
  const lit = await (await fetch(`${on}/`)).text();
  assert.ok(lit.includes(`window.${FEATURES_GLOBAL}={"bossHerdr":true,"bossOffice":true,"serverRoom":true,"projector":true,"meetingRoom":true,"doraemon":true,"king":"Demo Boss","owl":true,"owlName":"","mailbox":true,"dogPack":true,"pingAssets":false,"robot":true,"counselor":true,"counselorName":"","workBoards":true,"guardPersonal":false};`), lit);
  assert.equal((await fetch(`${on}${BALATRO_WEB.status}`)).status, 200);
  assert.equal((await fetch(`${on}/projector/latest`)).status, 200);
  assert.equal((await fetch(`${on}/doraemon/timelapse/latest`)).status, 200);
  assert.equal((await fetch(`${on}/serverroom/status`)).status, 200);
  assert.equal((await fetch(`${on}/meetings/room`)).status, 200);
});

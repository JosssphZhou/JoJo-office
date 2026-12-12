// The level-up cards (/cards) are the boss's alone: tried over real HTTP against the office's own request handler
// and the LAN visitor entrance, the boss's page gets the cards, the figure in their windows and their portraits, and
// a visitor, the LAN, a forwarded or cross-site request and a signed-in member get a refusal with none of them in it.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { Auth } from '../src/server/auth.js';
import { requestHandler } from '../src/server/http/router.js';
import { routes } from '../src/server/http/routes/index.js';
import { lanRequest } from '../src/server/lan-visitor/http.js';
import { people } from '../src/server/office/people.js';
import type { Ctx } from '../src/server/office/context.js';
import type { Accounts } from '../src/server/accounts.js';
import { NO_FEATURES } from '../src/shared/features.js';
import { LEVEL_CARD_PHOTOS, LEVEL_CARDS_DATA, LEVEL_CARDS_PAGE } from '../src/shared/level-cards.js';
import { CARD_FIGURES } from '../src/shared/card-figures.js';

const NAME = 'TEST CARD';
/** A figure of the test's own, a single box in a color nothing else here has. */
const SHADE = '#3366aa';
const figure = { figure: { boxes: [{ at: [0, 0, 0], size: [6, 4, 3], color: SHADE }], marks: [], hand: [6, 2, 1.5] }, props: { a: 'flashlight', b: 'no such prop' } };
/** A portrait of the test's own: a PNG's first bytes and a mark nothing else here has. */
const PHOTO = 'test-face.png';
const PHOTO_MARK = 'TEST-PORTRAIT';
const photoBytes = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(PHOTO_MARK)]);
const PATHS = [LEVEL_CARDS_PAGE, LEVEL_CARDS_DATA, CARD_FIGURES, LEVEL_CARD_PHOTOS + PHOTO];
const fixture = { generatedAt: 1, cards: [{ id: 'a', no: 3, of: 99, name: NAME, subtitle: 'x', avatar: 'patrol', levelFrom: 4, level: 5, tier: { name: 'COMMON', index: 1, of: 7 }, stats: { output: { value: 1, bar: 0.5, text: '50' }, memory: { value: null, bar: null, text: 'NO DATA YET' } }, toNext: 10, exp: { current: 1240, next: 1250 }, nightShift: true, nextTier: { name: 'UNCOMMON', atLevel: 10 } }] };

/** A GET with exactly these headers (fetch would put its own Host back), and what came back. */
function get(port: number, p: string, headers: Record<string, string> = {}): Promise<{ status: number; location?: string; type?: string; body: string }> {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: p, headers: { host: `127.0.0.1:${port}`, ...headers } }, (res) => {
      let body = '';
      res.setEncoding('latin1').on('data', (c) => (body += c)).on('end', () => resolve({ status: res.statusCode ?? 0, location: res.headers.location, type: res.headers['content-type'], body }));
    }).on('error', reject);
  });
}

/** The office's home with the test's portrait in the portraits' folder. */
function addPhoto(home: string) {
  mkdirSync(path.join(home, '升级卡片照片'));
  writeFileSync(path.join(home, '升级卡片照片', PHOTO), photoBytes);
}

async function listen(handler: http.RequestListener) {
  const server = http.createServer(handler);
  server.listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', r));
  return { server, port: (server.address() as AddressInfo).port };
}

function office(t: test.TestContext, source: 'herdr' | 'native') {
  const home = mkdtempSync(path.join(os.tmpdir(), 'level-cards-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  writeFileSync(path.join(home, 'cards.html'), '<!doctype html><title>cards</title>');
  const members = new Map([['member', { id: 'member', name: 'Member', role: 'member' }]]);
  const accounts = { sharedPassword: true, get: (id?: string) => (id ? members.get(id) : undefined) } as unknown as Accounts;
  const auth = new Auth(randomBytes(32), randomBytes(16), 'secret', accounts);
  const ctx = { cfg: { source, host: '127.0.0.1', port: 0, dir: home }, auth, accounts, clients: new Map(), features: NO_FEATURES, publicDir: home } as unknown as Ctx;
  Object.assign(ctx, people(ctx));
  return { ctx, home, auth };
}

test('the boss gets the cards; a visitor, the LAN, a forwarded or cross-site request get none', async (t) => {
  const { ctx, home } = office(t, 'herdr');
  writeFileSync(path.join(home, '升级卡片.json'), JSON.stringify(fixture));
  writeFileSync(path.join(home, '升级卡片头像.json'), JSON.stringify(figure));
  addPhoto(home);
  const { server, port } = await listen(requestHandler(ctx, routes));
  ctx.cfg.port = port;
  t.after(() => server.close());
  const mine = await get(port, LEVEL_CARDS_DATA);
  assert.equal(mine.status, 200);
  const body = JSON.parse(mine.body);
  assert.equal(body.cards[0].name, NAME);
  assert.deepEqual(body.cards[0].stats.memory, { bar: null, text: 'NO DATA YET' });
  assert.equal((await get(port, LEVEL_CARDS_PAGE)).status, 200);
  const myFigure = await get(port, CARD_FIGURES);
  assert.equal(myFigure.status, 200);
  assert.deepEqual(JSON.parse(myFigure.body), { figure: { ...figure.figure, marks: [] }, props: { a: 'flashlight' } });
  const myPhoto = await get(port, LEVEL_CARD_PHOTOS + PHOTO);
  assert.equal(myPhoto.status, 200);
  assert.equal(myPhoto.type, 'image/png');
  assert.equal(myPhoto.body, photoBytes.toString('latin1'));
  // Only a portrait's name in the portraits' folder: nothing beside it or under another name, and no error.
  for (const p of ['', 'missing.png', 'test-face.json', `..%2F${encodeURIComponent('升级卡片.json')}`, '..%2F..%2Fetc%2Fpasswd', '.test-face.png', 'test-face.png%00.json', `sub%2F${PHOTO}`]) {
    const r = await get(port, LEVEL_CARD_PHOTOS + p);
    assert.equal(r.status, 404, p);
    assert.ok(!r.body.includes(NAME) && !r.body.includes(PHOTO_MARK), p);
  }

  const refused = async (what: string, headers: Record<string, string>) => {
    for (const p of PATHS) {
      const r = await get(port, p, headers);
      assert.equal(r.status, 403, `${what}: ${p}`);
      assert.ok(!r.body.includes(NAME) && !r.body.includes(SHADE) && !r.body.includes(PHOTO_MARK), `${what}: ${p}`);
    }
  };
  await refused('forwarded', { 'x-forwarded-for': '192.168.1.8' });
  await refused('another website', { origin: 'https://evil.test', 'sec-fetch-site': 'cross-site' });
  await refused('another Host', { host: `192.168.1.8:${port}` });
  // A browser whose visitor cookie belongs to someone in the office as a visitor.
  const token = 'ab'.repeat(24);
  ctx.clients.set('v', { id: 'v', visitorToken: token, visitorMode: true, role: 'visitor', peer: { visitor: true } } as never);
  await refused('a visitor', { cookie: `office-visitor-${port}=${token}` });
  ctx.clients.set('v', { id: 'v', visitorToken: token, lanVisitor: true, peer: {} } as never);
  await refused('a LAN visitor', { cookie: `office-visitor-${port}=${token}` });
  ctx.clients.clear();

  const lan = await listen(lanRequest(ctx));
  t.after(() => lan.server.close());
  for (const p of PATHS) {
    const r = await get(lan.port, p);
    assert.notEqual(r.status, 200, `LAN ${p}`);
    assert.ok(!r.body.includes(NAME) && !r.body.includes(SHADE) && !r.body.includes(PHOTO_MARK), `LAN ${p}`);
  }

  // No file yet, or a broken one: no cards and no figure, not an error.
  rmSync(path.join(home, '升级卡片.json'));
  assert.deepEqual(JSON.parse((await get(port, LEVEL_CARDS_DATA)).body), { generatedAt: null, cards: [] });
  rmSync(path.join(home, '升级卡片头像.json'));
  assert.deepEqual(JSON.parse((await get(port, CARD_FIGURES)).body), { figure: null, props: {} });
  writeFileSync(path.join(home, '升级卡片.json'), '{"cards": [');
  const broken = await get(port, LEVEL_CARDS_DATA);
  assert.equal(broken.status, 200);
  assert.deepEqual(JSON.parse(broken.body), { generatedAt: null, cards: [] });
});

test("a card's portrait is as many pixels across its window as the card says, 32 when it says none or nonsense", async (t) => {
  const { ctx, home } = office(t, 'herdr');
  const widths = [40, undefined, 0, 'wide', 4000];
  const cards = widths.map((portraitWidth, i) => ({ ...fixture.cards[0], id: `w${i}`, portrait: PHOTO, portraitWidth }));
  writeFileSync(path.join(home, '升级卡片.json'), JSON.stringify({ generatedAt: 1, cards }));
  const { server, port } = await listen(requestHandler(ctx, routes));
  ctx.cfg.port = port;
  t.after(() => server.close());
  const body = JSON.parse((await get(port, LEVEL_CARDS_DATA)).body);
  assert.deepEqual(body.cards.map((c: { portraitWidth: number }) => c.portraitWidth), [40, 32, 32, 32, 32]);
});

test('in an office with a password, only a signed-in owner gets the cards', async (t) => {
  const { ctx, home, auth } = office(t, 'native');
  writeFileSync(path.join(home, '升级卡片.json'), JSON.stringify(fixture));
  writeFileSync(path.join(home, '升级卡片头像.json'), JSON.stringify(figure));
  addPhoto(home);
  const { server, port } = await listen(requestHandler(ctx, routes));
  ctx.cfg.port = port;
  t.after(() => server.close());
  const req = { headers: { host: `127.0.0.1:${port}` } } as http.IncomingMessage;
  const cookie = (account?: string) => auth.cookie(req, auth.issue(account), false).split(';')[0];
  // Not signed in: off to sign in, and back here after.
  for (const p of PATHS) {
    const away = await get(port, p);
    assert.equal(away.status, 302, p);
    assert.ok(!away.body.includes(NAME) && !away.body.includes(SHADE) && !away.body.includes(PHOTO_MARK), p);
  }
  assert.equal((await get(port, LEVEL_CARDS_PAGE)).location, `/login?next=${LEVEL_CARDS_PAGE}`);
  for (const p of PATHS) {
    const member = await get(port, p, { cookie: cookie('member') });
    assert.equal(member.status, 403, `member: ${p}`);
    assert.ok(!member.body.includes(NAME) && !member.body.includes(SHADE) && !member.body.includes(PHOTO_MARK), `member: ${p}`);
  }
  const owner = await get(port, LEVEL_CARDS_DATA, { cookie: cookie() });
  assert.equal(owner.status, 200);
  assert.equal(JSON.parse(owner.body).cards[0].name, NAME);
  const ownerFigure = await get(port, CARD_FIGURES, { cookie: cookie() });
  assert.equal(ownerFigure.status, 200);
  assert.equal(JSON.parse(ownerFigure.body).figure.boxes[0].color, SHADE);
  const ownerPhoto = await get(port, LEVEL_CARD_PHOTOS + PHOTO, { cookie: cookie() });
  assert.equal(ownerPhoto.status, 200);
  assert.equal(ownerPhoto.body, photoBytes.toString('latin1'));
});

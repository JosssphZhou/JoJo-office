// A new reply in the main conversation (client/features/owl/news.ts): its pane finishing a turn (herdr's
// status from working to done) is a reply the owl brings, once you're at the page and not away, and
// opening it is reading it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { awayOffice, until } from './support/away-office.js';

(globalThis as Record<string, unknown>).window = { __OFFICE_FEATURES__: { owl: true } };
const { OwlNews } = await import('../src/client/features/owl/news.js');

const away = { name: 'Demo Boss', status: { state: 'here' as const, since: 0, until: null } };
/** The boss's own page. */
const boss = { visitor: false, overview: false, name: 'Demo Boss', away, king: 'Demo Boss' };

test('a turn the main conversation finishes is a reply the owl brings; read, it is not brought again', () => {
  const n = new OwlNews();
  n.see('main', 'working');
  assert.equal(n.due(true, false, boss), false, 'still working: nothing to bring');
  n.see('main', 'done');
  assert.equal(n.unread, true);
  assert.equal(n.due(true, false, boss), true, 'it sets off');
  assert.equal(n.due(true, true, boss), false, 'on its way already: not sent again');
  n.read();
  n.see('main', 'done');
  assert.equal(n.due(true, false, boss), false, 'the same finished turn is no new reply');
  n.see('main', 'working');
  n.see('main', 'done');
  assert.equal(n.unread, true, 'the next turn is');
});

test('while you are not at the page or away it waits, and comes once you are back with it unread', () => {
  const n = new OwlNews();
  n.see('main', 'working');
  n.see('main', 'done');
  assert.equal(n.due(false, false, boss), false, 'page hidden or away: it stays on its perch');
  assert.equal(n.due(true, false, boss), true, 'back: it comes');
});

test('a pane already done when the page opens, or another pane becoming the main conversation, is no reply', () => {
  const n = new OwlNews();
  n.see('main', 'done');
  assert.equal(n.unread, false);
  n.see('main', 'working');
  n.see('other', 'done');
  assert.equal(n.unread, false);
  n.see('other', 'needs_input');
  assert.equal(n.unread, false, 'a question waiting for you is the desk letter, not this');
});

test('only the boss’s own page brings a reply: a local onlooker, the overview and a visitor do not', () => {
  const n = new OwlNews();
  n.see('main', 'working');
  n.see('main', 'done');
  assert.equal(n.due(true, false, boss), true, 'the boss’s page: it sets off');
  assert.equal(n.due(true, false, { ...boss, name: 'Guest' }), false, 'a page on this computer nobody signed in to');
  assert.equal(n.due(true, false, { ...boss, overview: true }), false, 'the overview (the timelapse’s page), even under the boss’s name');
  assert.equal(n.due(true, false, { ...boss, visitor: true }), false, 'a visitor, even under the boss’s name');
  assert.equal(n.due(true, false, { ...boss, away: null }), true, 'an office that doesn’t track the boss being away still knows them by name');
  assert.equal(n.due(true, false, { ...boss, away: null, king: '' }), false, 'an office with no boss: nobody is brought it');
});

test('the office passes on a reply call only from the boss’s page, and one a few seconds', async (t) => {
  const o = await awayOffice(t);
  const boss = await o.connect(), again = await o.connect(), onlooker = await o.connect('Guest', false), timelapse = await o.connect('Away Test Boss', false);
  const heard = (c: { inbox: { t: string; news?: boolean }[] }) => c.inbox.filter((m) => m.t === 'peer.owlcall' && m.news === true).length;
  await onlooker.send({ t: 'owl.call', news: true });
  await onlooker.send({ t: 'owl.call' });
  await until(() => boss.inbox.some((m) => m.t === 'peer.owlcall'));
  assert.equal(heard(boss), 0, 'an onlooker’s page under another name sends nobody a reply');
  await boss.send({ t: 'owl.call', news: true });
  await until(() => heard(onlooker) === 1);
  await again.send({ t: 'owl.call', news: true });
  await timelapse.send({ t: 'owl.call', news: true });
  assert.equal(heard(onlooker), 1, 'the boss’s other page, a moment later, is the same reply');
  assert.equal(heard(boss), 0);
});

test('sending the owl home is passed on as that, so it flies back on everyone’s page', async (t) => {
  const o = await awayOffice(t);
  const boss = await o.connect(), onlooker = await o.connect('Guest', false);
  await boss.send({ t: 'owl.call', home: true });
  await until(() => onlooker.inbox.some((m) => m.t === 'peer.owlcall'));
  assert.deepEqual(onlooker.inbox.find((m) => m.t === 'peer.owlcall'), { t: 'peer.owlcall', id: boss.inbox[0].you, home: true });
});

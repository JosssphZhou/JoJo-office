// Voice in the visitor office (`agent-office visitor`), from the page, with Chromium's fake microphone
// (a beep) standing in for a real one:
//   1. Two visitors in the lobby. One holds the talk key: the browser asks for the microphone only then,
//      the other's connection comes up, the audio track is live and carries sound, and a badge shows over
//      the talker's head. Letting go mutes: no more sound, no badge.
//   2. The settings' microphone part, for someone in voice: the device, how they talk, the talk key and the
//      switch that turns the microphone off. Then an open mic: with no key held, sound louder than the
//      line on the meter is sent, and the listener hears it.
//   3. A visitor who refuses the microphone: told how to allow it, still walking around, and the settings
//      say what to do.
// It writes numbered screenshots and what it measured (voice-log.json) into the folder.
//   node tests/browser/visitor-voice.mjs http://127.0.0.1:4720 /tmp/visitor-evidence
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
const [base, out] = process.argv.slice(2);
if (!base || !out || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Give a local visitor office and a folder for the screenshots');
await mkdir(out, { recursive: true });
assert.equal((await (await fetch(`${base}/api/health`)).json()).visitor, true, `${base} is not a visitor office`);
const browser = await chromium.launch({
  headless: true,
  ...(process.env.OFFICE_BROWSER ? { executablePath: process.env.OFFICE_BROWSER } : { channel: 'chromium' }),
  args: ['--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
});
const log = [];
const note = (what, data = {}) => {
  log.push({ at: new Date().toISOString(), what, ...data });
  console.log(`✓ ${what}`, JSON.stringify(data));
};
const errors = [];

/** A visitor walks in. `microphone`: what the browser answers when the page asks for it ('granted' or 'denied'). */
async function enter(name, color, microphone) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'zh-CN', deviceScaleFactor: 1, permissions: microphone === 'granted' ? ['microphone'] : [] });
  await context.addInitScript(
    ([name, color]) => {
      localStorage.setItem('agent-office.profile', JSON.stringify({ name, color, look: { skin: 2, hair: 1, style: 0 } }));
      localStorage.setItem('agent-office.visitor-guide', '1');
    },
    [name, color],
  );
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  page.on('pageerror', (e) => errors.push(`${name}: ${e}`));
  await page.goto(`${base}/`);
  await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'), null, { timeout: 90000 });
  await page.waitForTimeout(1500);
  return page;
}
const place = (page, x, z, lookX, lookZ) =>
  page.evaluate(
    ([x, z, lookX, lookZ]) => {
      const o = window.__office;
      o.player.pos.set(x, 0, z);
      o.player.facing = Math.atan2(lookX - x, lookZ - z);
      o.player.camYaw = o.player.facing - Math.PI;
    },
    [x, z, lookX, lookZ],
  );
const openVoiceSettings = async (page) => {
  await page.keyboard.press('Tab');
  await page.waitForTimeout(500);
  await page.locator('.menu-item').filter({ hasText: '设置' }).first().click();
  await page.waitForTimeout(600);
  await page.locator('.settings-tab').nth(1).click();
  await page.waitForTimeout(800);
  await page.locator('.voice-setting').scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
};

try {
  // ---- 1. One talks, the other hears -----------------------------------------------------------------
  const talker = await enter('小周-说话', '#ef476f', 'granted');
  const listener = await enter('朋友-在听', '#4f86f7', 'granted');
  // Face to face in the lobby, a few meters apart.
  await place(talker, 6, 2, 6, 5);
  await place(listener, 6, 5.2, 6, 2);
  await listener.waitForTimeout(1500);
  const talkerId = await talker.evaluate(() => window.__office.store.you);
  const arrival = await talker.evaluate(async () => ({ inVoice: window.__voice.inVoice, microphonePermission: await window.__voice.micPermission(), pushToTalk: window.__voice.config.pushToTalk }));
  assert.equal(arrival.inVoice, false, 'nobody is in voice on arrival');
  // (That the key is V is what the rest of this shows: holding V is what makes the talker heard.)
  assert.equal(arrival.pushToTalk, true, 'push to talk is the default');
  note('on arrival: not in voice, push to talk on V', arrival);
  await listener.screenshot({ path: `${out}/21-语音-说话前.png` });

  // The talker holds V: the first press joins voice, and it stays down.
  await talker.keyboard.down('KeyV');
  await talker.waitForFunction(() => window.__voice.inVoice, null, { timeout: 15000 });
  await listener.waitForFunction((id) => window.__voice.conns.get(id)?.pc.connectionState === 'connected' && !!window.__voice.conns.get(id)?.audioStream, talkerId, { timeout: 30000 });
  // The fake microphone beeps about once a second, and the badge stays up for a moment after each beep.
  // The screenshot is taken while it is up: it was showing just before and is still showing just after.
  const badgeUp = (id) => window.__office.remotes.get(id)?.person.mic.group.visible === true;
  let badgeVisible = false;
  for (let tries = 0; tries < 8 && !badgeVisible; tries++) {
    await listener.waitForFunction(badgeUp, talkerId, { timeout: 30000, polling: 20 });
    await listener.screenshot({ path: `${out}/22-语音-说话中-头顶有声音图标.png` });
    badgeVisible = await listener.evaluate(badgeUp, talkerId);
  }
  assert.equal(badgeVisible, true, 'the badge shows over the talker');
  await listener.waitForFunction((id) => window.__voice.levelOf(id) > 0.04, talkerId, { timeout: 30000, polling: 20 });
  const heard = await listener.evaluate(async (id) => {
    const c = window.__voice.conns.get(id);
    const level = window.__voice.levelOf(id);
    const stats = [...(await c.pc.getStats()).values()];
    const inbound = stats.find((s) => s.type === 'inbound-rtp' && s.kind === 'audio');
    const pair = stats.find((s) => s.type === 'candidate-pair' && s.nominated);
    const local = stats.find((s) => s.id === pair?.localCandidateId);
    const track = c.audioStream.getAudioTracks()[0];
    const peer = window.__office.store.peers.get(id);
    return {
      connectionState: c.pc.connectionState,
      iceConnectionState: c.pc.iceConnectionState,
      route: local?.candidateType ?? null,
      track: { kind: track.kind, readyState: track.readyState },
      inbound: inbound && { bytesReceived: inbound.bytesReceived, packetsReceived: inbound.packetsReceived, totalAudioEnergy: inbound.totalAudioEnergy },
      level,
      peer: { voice: peer.voice, muted: peer.muted },
    };
  }, talkerId);
  assert.equal(heard.connectionState, 'connected');
  assert.deepEqual(heard.track, { kind: 'audio', readyState: 'live' });
  assert.ok(heard.inbound.bytesReceived > 0 && heard.inbound.totalAudioEnergy > 0, 'sound arrives');
  assert.ok(heard.level > 0.04, 'and is loud enough to count as talking');
  assert.deepEqual(heard.peer, { voice: true, muted: false });
  note('the listener hears the talker, and sees the badge over their head', { ...heard, badgeVisible });

  // The settings' microphone part, while in voice.
  await openVoiceSettings(talker);
  const settingsText = (await talker.locator('.voice-setting').innerText()).replace(/\s*\n\s*/g, ' | ');
  assert.match(settingsText, /麦克风/);
  assert.match(settingsText, /说话方式/);
  assert.match(settingsText, /说话键/);
  await talker.screenshot({ path: `${out}/24-设置-麦克风.png` });
  note('the microphone settings', { text: settingsText.slice(0, 400) });
  await talker.keyboard.press('Escape');
  await talker.waitForTimeout(400);

  // Letting go mutes: the listener sees it, and no more sound comes.
  await talker.keyboard.up('KeyV');
  await listener.waitForFunction((id) => window.__office.store.peers.get(id).muted === true, talkerId, { timeout: 10000 });
  await listener.waitForTimeout(1500);
  const quiet = await listener.evaluate(async (id) => {
    const c = window.__voice.conns.get(id);
    const energy = async () => [...(await c.pc.getStats()).values()].find((s) => s.type === 'inbound-rtp' && s.kind === 'audio')?.totalAudioEnergy;
    const e1 = await energy();
    await new Promise((r) => setTimeout(r, 1500));
    const e2 = await energy();
    return { peerMuted: window.__office.store.peers.get(id).muted, energyGrowthWhileMuted: e2 - e1, level: window.__voice.levelOf(id), badgeVisible: window.__office.remotes.get(id).person.mic.group.visible };
  }, talkerId);
  assert.equal(quiet.peerMuted, true);
  assert.ok(quiet.energyGrowthWhileMuted < 1e-6, 'nothing is heard once the key is up');
  assert.equal(quiet.badgeVisible, false);
  note('after letting go: muted, silent, no badge', quiet);
  await listener.screenshot({ path: `${out}/23-语音-松开后.png` });

  // ---- 2. An open mic, with voice detection ----------------------------------------------------------
  await openVoiceSettings(talker);
  await talker.locator('.voice-setting').getByText('自由说话', { exact: true }).click();
  await talker.waitForTimeout(1500);
  const openMic = (await talker.locator('.voice-setting').innerText()).replace(/\s*\n\s*/g, ' | ');
  assert.match(openMic, /声音检测/, 'an open mic has the voice detection meter and its line');
  assert.equal(await talker.locator('.voice-setting .voice-meter').count(), 1);
  await talker.screenshot({ path: `${out}/24b-设置-自由说话-声音检测.png` });
  await talker.keyboard.press('Escape');
  await talker.waitForTimeout(400);
  // No key is held: the fake microphone's beeps are louder than the line, so they are sent, and heard.
  await listener.waitForFunction((id) => window.__office.store.peers.get(id).muted === false && window.__voice.levelOf(id) > 0.04, talkerId, { timeout: 30000, polling: 20 });
  const heardOpen = await listener.evaluate((id) => ({ peerMuted: window.__office.store.peers.get(id).muted, level: window.__voice.levelOf(id) }), talkerId);
  const talkerOpen = await talker.evaluate(() => ({ pushToTalk: window.__voice.config.pushToTalk, gate: window.__voice.config.gate, micOff: window.__voice.micOff }));
  note('an open mic: heard with no key held', { settings: openMic.slice(0, 300), talker: talkerOpen, listener: heardOpen });
  // M turns the microphone off, whatever the mode: the listener sees it muted and hears nothing more.
  await talker.keyboard.press('KeyM');
  await listener.waitForFunction((id) => window.__office.store.peers.get(id).muted === true, talkerId, { timeout: 10000 });
  await listener.waitForTimeout(1200);
  const off = await listener.evaluate(async (id) => {
    const c = window.__voice.conns.get(id);
    const energy = async () => [...(await c.pc.getStats()).values()].find((s) => s.type === 'inbound-rtp' && s.kind === 'audio')?.totalAudioEnergy;
    const e1 = await energy();
    await new Promise((r) => setTimeout(r, 1500));
    return { peerMuted: window.__office.store.peers.get(id).muted, energyGrowthWhileOff: (await energy()) - e1 };
  }, talkerId);
  assert.ok(off.energyGrowthWhileOff < 1e-6, 'nothing is heard with the microphone off');
  note('M turns the microphone off', { ...off, talkerMicOff: await talker.evaluate(() => window.__voice.micOff) });
  await talker.context().close();
  await listener.context().close();

  // ---- 3. The microphone refused -----------------------------------------------------------------------
  const refused = await enter('没给麦克风', '#ffd166', 'denied');
  const before = await refused.evaluate(async () => ({ permission: (await navigator.permissions.query({ name: 'microphone' })).state, inVoice: window.__voice.inVoice, problem: window.__voice.micProblem }));
  assert.equal(before.problem, null, 'nothing is asked, so nothing is refused, until they talk');
  await refused.keyboard.down('KeyV');
  await refused.waitForFunction(() => window.__voice.micProblem !== null, null, { timeout: 15000 });
  await refused.keyboard.up('KeyV');
  await refused.waitForTimeout(500);
  const told = await refused.evaluate(() => ({ inVoice: window.__voice.inVoice, problem: window.__voice.micProblem, toasts: [...document.querySelectorAll('.ui-toast')].map((t) => t.textContent) }));
  assert.equal(told.problem, 'denied');
  assert.equal(told.inVoice, false);
  assert.ok(told.toasts.some((t) => /浏览器拦住了这个页面的麦克风/.test(t)), 'they are told the microphone is blocked, and how to allow it');
  note('the microphone is refused: they are told, and are not in voice', { before, ...told });
  await refused.screenshot({ path: `${out}/25-麦克风被拒-提示.png` });
  // Still walking: out of the elevator and across the lobby.
  const at = () => refused.evaluate(() => ({ x: +window.__office.player.pos.x.toFixed(2), z: +window.__office.player.pos.z.toFixed(2) }));
  const from = await at();
  await refused.keyboard.down('KeyW');
  await refused.waitForTimeout(2500);
  await refused.keyboard.up('KeyW');
  const to = await at();
  const moved = Math.hypot(to.x - from.x, to.z - from.z);
  assert.ok(moved > 3, 'they walk on');
  const others = await refused.evaluate(() => ({ workers: window.__office.store.workers.size, connected: window.__office.net.up }));
  note('still walking around the office', { from, to, moved, ...others });
  await refused.waitForTimeout(3600);
  await refused.screenshot({ path: `${out}/26-麦克风被拒-照样能逛.png` });
  await openVoiceSettings(refused);
  const help = { note: await refused.locator('.voice-setting .ui-note').first().innerText(), button: await refused.locator('.voice-setting .ui-field-row .ui-btn').first().innerText() };
  assert.match(help.note, /在网站设置里允许麦克风/);
  assert.match(help.button, /重试/);
  note('the settings say how to allow it again', help);
  await refused.screenshot({ path: `${out}/27-麦克风被拒-设置里的说明.png` });
  assert.deepEqual(errors, [], 'no page errors');
} finally {
  await writeFile(`${out}/voice-log.json`, JSON.stringify({ base, log, errors }, null, 2));
  await browser.close();
}
console.log(`\n${log.length} checks passed. Screenshots and voice-log.json are in ${out}`);

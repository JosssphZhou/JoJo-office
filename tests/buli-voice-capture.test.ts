// Chromium's silent speaker sink changes scheduling after 30 s. Exercise the actual recording
// pipeline twice across that boundary with a fake device, never the machine's microphone.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';

const { transformSync } = createRequire(import.meta.resolve('tsx'))('esbuild');

/** 16 kHz, 16-bit mono PCM WAV from generated samples in -1..1. */
function wavOf(samples: Float32Array) {
  const rate = 16000, data = Buffer.alloc(44 + samples.length * 2);
  data.write('RIFF', 0); data.writeUInt32LE(data.length - 8, 4); data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22);
  data.writeUInt32LE(rate, 24); data.writeUInt32LE(rate * 2, 28);
  data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34); data.write('data', 36); data.writeUInt32LE(data.length - 44, 40);
  samples.forEach((s, i) => data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s)) * 32767), 44 + i * 2));
  return data;
}

/** Runs the page's real capture code on a fake microphone playing `wav`; resolves with each phrase's length in seconds.
 * `windows` collects, for each rolling window, its length and where in it the loudest sample is (both in seconds), and how loud that is. */
async function phrasesFrom(wav: string, count: number, timeout: number, windows: { length: number; peakAt: number; peak: number }[] = []): Promise<number[]> {
  const worklet = readFileSync(new URL('../src/client/features/buli-voice/capture-worklet.js', import.meta.url));
  const server = http.createServer((req, res) => {
    if (req.url === '/worklet.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); res.end(worklet); }
    else res.end('<button>Start</button>');
  });
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    server.listen(0, '127.0.0.1');
    await new Promise<void>(resolve => server.once('listening', resolve));
    browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}%noloop`] });
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}`);
    const source = readFileSync(new URL('../src/client/features/buli-voice/capture.ts', import.meta.url), 'utf8').replace(/^import workletUrl.*\n/, "const workletUrl='/worklet.js';\n");
    const code = transformSync(source, { loader: 'ts', format: 'iife', globalName: 'Capture', target: 'es2022' }).code;
    await page.evaluate(code + `;window.phrases=[];window.windows=[];window.begin=async()=>{window.recording=await Capture.captureBuli(pcm=>window.phrases.push(atob(pcm).length/32000),()=>{},pcm=>{const b=atob(pcm);let peak=0,at=0;for(let i=0;i<b.length;i+=2){const v=Math.abs((b.charCodeAt(i)|(b.charCodeAt(i+1)<<8))<<16>>16);if(v>peak){peak=v;at=i/2;}}window.windows.push({length:b.length/32000,peakAt:at/16000,peak:peak/32767});});};`);
    await page.locator('button').click();
    await page.evaluate('window.begin()');
    await page.waitForFunction(`window.phrases.length >= ${count}`, undefined, { timeout }).catch(() => {});
    const lengths: number[] = await page.evaluate('window.phrases');
    windows.push(...await page.evaluate('window.windows') as typeof windows);
    await page.evaluate('window.recording.stop()');
    return lengths;
  } finally {
    await browser?.close();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
}

test('a short sentence said over music playing in the room still reaches the recognizer as its own phrase', { timeout: 40_000 }, async () => {
  const temp = mkdtempSync(path.join(os.tmpdir(), 'buli-capture-'));
  try {
    // Generated music, no recording: chords, a kick on every beat and a hat between, about RMS 0.02 at the microphone,
    // which never falls below the old fixed 0.012 floor. Two 0.6 s utterances stand well above it.
    const rate = 16000, samples = new Float32Array(rate * 12);
    for (let i = 0; i < samples.length; i++) {
      const t = i / rate, beat = i % 8000, off = (i + 4000) % 8000;
      samples[i] = .008 * (Math.sin(2 * Math.PI * 110 * t) + .6 * Math.sin(2 * Math.PI * 220 * t) + .4 * Math.sin(2 * Math.PI * 277 * t))
        + (beat < 2400 ? .05 * Math.sin(2 * Math.PI * 60 * beat / rate) * Math.exp(-beat / 640) : 0)
        + (off < 800 ? .02 * (Math.random() * 2 - 1) * Math.exp(-off / 200) : 0);
    }
    for (const at of [4, 8]) for (let i = 0; i < rate * .6; i++) samples[at * rate + i] += Math.sin(i * 2 * Math.PI * 440 / rate) * .25;
    const wav = path.join(temp, 'music.wav');
    writeFileSync(wav, wavOf(samples));
    const lengths = await phrasesFrom(wav, 2, 14_000);
    assert.equal(lengths.length, 2, `both utterances must be cut out of the music: ${JSON.stringify(lengths)}`);
    for (const length of lengths) assert.ok(length >= .5 && length <= 1.2, `an utterance is a short phrase, not the music around it: ${length} s`);
  } finally { rmSync(temp, { recursive: true, force: true }); }
});

test('a local microphone retains both full utterances across 30 seconds of silent output', { timeout: 120_000 }, async () => {
  const temp = mkdtempSync(path.join(os.tmpdir(), 'buli-capture-'));
  try {
    // Two generated tones, no recording or personal audio.
    const rate = 16000, samples = new Float32Array(rate * 40);
    for (const at of [1, 34]) for (let i = 0; i < rate * 2; i++) samples[at * rate + i] = Math.round(Math.sin(i * 2 * Math.PI * 440 / rate) * 7000) / 32767;
    const wav = path.join(temp, 'synthetic.wav');
    writeFileSync(wav, wavOf(samples));
    // 40 s of audio; the slack is for a machine busy with other test files, where the page starts and runs slower.
    const lengths = await phrasesFrom(wav, 2, 100_000);
    assert.equal(lengths.length, 2);
    for (const length of lengths) assert.ok(length >= 1.9 && length <= 2.3, `the complete 2 s utterance must survive: ${length} s`);
  } finally { rmSync(temp, { recursive: true, force: true }); }
});

test('a call whose second syllable falls under the room noise is still heard whole in a rolling window', { timeout: 30_000 }, async () => {
  const temp = mkdtempSync(path.join(os.tmpdir(), 'buli-capture-'));
  try {
    // Generated sound only. A room at RMS 0.018 with a short knock every 0.48 s, like the MacBook Air room the bug
    // was measured in, and a two-syllable call at 3 s: a loud first syllable, then a second one barely above the room.
    // Pauses never cut such a call out whole (it came out as 0.2-0.3 s of its first syllable), so the name was missed.
    const rate = 16000, samples = new Float32Array(rate * 7);
    let seed = 7; const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
    for (let i = 0; i < samples.length; i++) samples[i] = noise() * .03 + (i % 7680 < 480 ? noise() * .12 : 0);
    for (let i = 0; i < rate * .25; i++) samples[3 * rate + i] += Math.sin(i * 2 * Math.PI * 300 / rate) * .3;
    for (let i = 0; i < rate * .3; i++) samples[3.3 * rate + i] += Math.sin(i * 2 * Math.PI * 220 / rate) * .06;
    const wav = path.join(temp, 'room.wav');
    writeFileSync(wav, wavOf(samples));
    const windows: { length: number; peakAt: number; peak: number }[] = [];
    await phrasesFrom(wav, 99, 9_000, windows);
    const whole = windows.filter(w => w.length === 2);
    // A window every half second, so the call goes out at most half a second after it is said: one every second
    // holds a call in only two windows, and the dog answered up to a second late.
    // The call's loudest sample sits in every window that holds it, so they are the ones with the loudest peak.
    const loudest = Math.max(...whole.map(w => w.peak));
    assert.ok(whole.filter(w => w.peak === loudest).length >= 3, `the call is in a window every half second: ${JSON.stringify(whole)}`);
    // Some window holds the whole call, both syllables, with room to spare on each side.
    assert.ok(whole.some(w => w.peakAt >= .3 && w.peakAt <= 1.2), `the call sits inside a window: ${JSON.stringify(whole)}`);
  } finally { rmSync(temp, { recursive: true, force: true }); }
});

test('a call window that comes while the call before is still being checked is sent once the check is back', async () => {
  // The page's real listening code (features/buli-voice) on a stand-in microphone that hands over 20 ms frames
  // directly, and a server whose answers the test gives out. Each frame is a flat level of its own, so the last sample
  // of a window says which frame ends it.
  const level = (frame: number) => .01 + frame / 10_000;
  let node: { port: { onmessage: ((e: { data: Float32Array }) => void) | null } } | undefined;
  const audio: { pcm: string; answer(body: unknown): void }[] = [];
  const noop = () => {};
  const saved = { window: globalThis.window, document: globalThis.document, localStorage: globalThis.localStorage, fetch: globalThis.fetch };
  Object.assign(globalThis, {
    window: { addEventListener: noop },
    document: { visibilityState: 'visible', hasFocus: () => true, addEventListener: noop },
    localStorage: { getItem: () => null, setItem: noop },
    AudioContext: class { audioWorklet = { addModule: async () => {} }; createMediaStreamSource() { return { connect: noop }; } async resume() {} async close() {} },
    AudioWorkletNode: class { port = { onmessage: null }; disconnect() {} constructor() { node = this; } },
    fetch: async (_: string, init: { body: string }) => {
      const body = JSON.parse(init.body);
      const json = body.action === 'audio' ? await new Promise(answer => audio.push({ pcm: body.pcm, answer })) : body.action === 'open' ? { ready: true } : {};
      return { ok: true, json: async () => json };
    },
  });
  Object.assign(navigator, { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) } });
  try {
    const { installBuliVoice } = await import('../src/client/features/buli-voice/index.ts');
    const { store } = await import('../src/client/state/index.ts');
    Object.assign(store, { you: 'owner' });
    let tick = noop;
    let opened = 0;
    const ctx = { inOffice: () => true, player: { pos: { y: 0 } }, ticks: { add: (_: string, fn: () => void) => { tick = fn; } } };
    const bar = { open: () => { opened++; }, active: () => opened > 0, busy: () => false, fill: noop, send: async () => {}, close: noop };
    installBuliVoice(ctx as never, bar);
    const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r)); };
    tick(); await settle();
    assert.ok(node, 'it listens');
    let frame = 0;
    const frames = (n: number) => { for (let i = 0; i < n; i++, frame++) node!.port.onmessage!({ data: new Float32Array(320).fill(level(frame)) }); };
    const last = (pcm: string) => Buffer.from(pcm, 'base64').readInt16LE(Buffer.from(pcm, 'base64').length - 2);
    // Two seconds in, the first window goes out; its check takes long.
    frames(100); await settle();
    assert.equal(audio.length, 1);
    assert.equal(last(audio[0].pcm), Math.round(level(99) * 32767));
    // Two more windows while it is being checked: only the newest is kept.
    frames(50); await settle();
    assert.equal(audio.length, 1, 'one window at a time');
    audio[0].answer({ wake: false, text: '' }); await settle();
    assert.equal(audio.length, 2, 'the window kept during the check goes out once the check is back');
    assert.equal(last(audio[1].pcm), Math.round(level(149) * 32767), 'it is the newest window');
    // A window kept while a check comes back as a call is not sent: Buli is now listening to sentences.
    frames(25); await settle();
    audio[1].answer({ wake: true, text: '' }); await settle();
    assert.equal(opened, 1);
    assert.equal(audio.length, 2, 'woken, the kept call window is dropped');
  } finally { Object.assign(globalThis, saved); }
});

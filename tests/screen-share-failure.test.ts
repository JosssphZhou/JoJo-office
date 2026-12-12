// Pressing E at the office TV asks for a screen to share. Whatever stops that has to come back as something
// the TV and a toast can say: a request refused on the spot (the desktop client from before it could share
// screens refuses every one) used to come back as nothing at all, and the TV did nothing.
import test from 'node:test';
import assert from 'node:assert/strict';

const refused = (message: string) => Object.assign(new Error(message), { name: 'NotAllowedError' });
let reject: Error = refused('Permission denied');
Object.assign(globalThis, { window: { isSecureContext: true } });
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
  userAgent: 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/152.0.7977.130 Electron/44.5.1 Safari/537.36',
  language: 'en', mediaDevices: { getDisplayMedia: async () => { throw reject; } } } });
const { Voice } = await import('../src/client/voice.ts');

/** startShare on a Voice with nobody connected (its constructor's level timer isn't started). */
function share() {
  const voice = Object.assign(Object.create(Voice.prototype), { screen: null, conns: new Map(), changed() {} });
  return voice.startShare();
}

test('a desktop client that refuses on the spot says it can\'t share screens', async () => {
  reject = refused('Permission denied');
  const failure = await share();
  assert.match(failure?.text ?? '', /desktop client/i);
  assert.equal(failure?.quiet, undefined);
});

test('an OS without screen recording permission for the browser says the permission is missing, not where to allow it', async () => {
  (globalThis.window as { officeScreenCapture?: object }).officeScreenCapture = undefined;
  Object.defineProperty(globalThis.navigator, 'userAgent', { configurable: true, value: 'Mozilla/5.0 (Macintosh) Chrome/153.0.0.0 Safari/537.36' });
  reject = refused('Permission denied by system');
  assert.equal((await share())?.text, 'Screen recording permission needed');
});

test('closing the picker is still said on the TV, without a warning', async () => {
  reject = refused('Permission denied');
  const failure = await share();
  assert.ok(failure?.text);
  assert.equal(failure?.quiet, true);
});

test("cancelling the desktop client's own chooser is not reported as an error", async () => {
  Object.defineProperty(globalThis.navigator, 'userAgent', { configurable: true, value: 'Mozilla/5.0 (Macintosh) Chrome/152.0.7977.130 Electron/44.5.1 Safari/537.36' });
  (globalThis.window as { officeScreenCapture?: object }).officeScreenCapture = {};
  // What Electron 44.5.1 rejects with when desktop/display-media.mjs answers the request with null.
  reject = Object.assign(new Error('Invalid capture constraints'), { name: 'AbortError' });
  const failure = await share();
  assert.doesNotMatch(failure?.text ?? '', /Invalid capture constraints/);
  assert.equal(failure?.quiet, true);
});

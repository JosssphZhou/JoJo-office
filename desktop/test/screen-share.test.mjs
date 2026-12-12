import test from 'node:test';
import assert from 'node:assert/strict';
import { configurePermissions, OFFICE } from '../security.mjs';
import { configureDisplayMedia, configureScreenAccess, SCREEN_SETTINGS } from '../display-media.mjs';

test('the office can request display capture while microphone and other origins stay denied', () => {
  const session = { setPermissionCheckHandler: fn => { session.check = fn; },
    setPermissionRequestHandler: fn => { session.request = fn; } };
  configurePermissions(session);
  assert.equal(session.check(null, 'display-capture', OFFICE), true);
  assert.equal(session.check(null, 'media', OFFICE), false);
  assert.equal(session.check(null, 'display-capture', 'https://example.com'), false);
  let answer;
  session.request(null, 'display-capture', result => { answer = result; }, { requestingUrl: OFFICE + '/' });
  assert.equal(answer, true);
  session.request(null, 'media', result => { answer = result; }, { requestingUrl: OFFICE + '/', securityOrigin: OFFICE + '/', mediaTypes: [] });
  assert.equal(answer, true, 'Electron 44 display capture uses an empty device list');
  for (const mediaTypes of [['audio'], ['video'], ['audio', 'video'], undefined]) {
    session.request(null, 'media', result => { answer = result; }, { requestingUrl: OFFICE, securityOrigin: OFFICE, mediaTypes });
    assert.equal(answer, false, 'real devices and ambiguous requests stay denied');
  }
  session.request(null, 'media', result => { answer = result; }, { requestingUrl: OFFICE, securityOrigin: 'https://example.com', mediaTypes: [] });
  assert.equal(answer, false);
});

test('display requests require the office top frame and gesture, then use only the chosen source', async () => {
  const frame = { url: OFFICE + '/' }; frame.top = frame;
  let handler, options, sourcesRead = 0, response = 1;
  const session = { setDisplayMediaRequestHandler: (fn, opts) => { handler = fn; options = opts; } };
  const sources = [{ id: 'screen:1', name: 'Screen' }, { id: 'window:2', name: 'Window' }];
  configureDisplayMedia(session, {
    desktopCapturer: { getSources: async () => { sourcesRead++; return sources; } },
    dialog: { showMessageBox: async () => ({ response }) },
    BrowserWindow: { fromWebContents: () => null }, webContents: { fromFrame: () => null },
  });
  assert.deepEqual(options, { useSystemPicker: true });
  const request = { frame, securityOrigin: OFFICE + '/', userGesture: true, videoRequested: true };
  let result;
  const invoke = async patch => { await handler({ ...request, ...patch }, value => { result = value; }); return result; };
  assert.deepEqual(await invoke({}), { video: sources[1] });
  response = sources.length;
  assert.equal(await invoke({}), null);
  const before = sourcesRead;
  for (const patch of [{ frame: null }, { userGesture: false }, { videoRequested: false },
    { securityOrigin: 'https://example.com' }, { frame: { url: OFFICE, top: frame } }]) {
    assert.equal(await invoke(patch), null);
  }
  assert.equal(sourcesRead, before);
});

test('capture errors cancel the request; navigation while choosing cannot grant a stale request', async () => {
  const frame = { url: OFFICE + '/' }; frame.top = frame;
  let handler;
  const session = { setDisplayMediaRequestHandler: fn => { handler = fn; } };
  const request = { frame, securityOrigin: OFFICE, userGesture: true, videoRequested: true };
  const deps = { desktopCapturer: { getSources: async () => [{ id: 'screen:1', name: 'Screen' }] },
    dialog: { showMessageBox: async () => { frame.url = 'https://example.com'; return { response: 0 }; } },
    BrowserWindow: { fromWebContents: () => null }, webContents: { fromFrame: () => null } };
  configureDisplayMedia(session, deps);
  let result;
  await handler(request, value => { result = value; });
  assert.equal(result, null);
  frame.url = OFFICE;
  deps.desktopCapturer.getSources = async () => { throw new Error('permission denied'); };
  await handler(request, value => { result = value; });
  assert.equal(result, null);
});

test('the sandbox bridge exposes screen status and one fixed settings URL only to the office', async () => {
  const handlers = new Map(), opened = [];
  const frame = { url: OFFICE + '/' }; frame.top = frame;
  configureScreenAccess({ handle: (name, fn) => handlers.set(name, fn) }, {
    platform: 'darwin', systemPreferences: { getMediaAccessStatus: () => 'denied' },
    shell: { openExternal: async url => opened.push(url) },
  });
  assert.equal(handlers.get('office:screen-status')({ senderFrame: frame }), 'denied');
  await handlers.get('office:screen-settings')({ senderFrame: frame });
  assert.deepEqual(opened, [SCREEN_SETTINGS]);
  assert.throws(() => handlers.get('office:screen-status')({ senderFrame: null }));
  await assert.rejects(handlers.get('office:screen-settings')({ senderFrame: { url: 'https://example.com' } }));
  assert.equal(opened.length, 1);
});

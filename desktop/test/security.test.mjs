import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { OFFICE, destination, protectContents, configurePermissions } from '../security.mjs';

const port = Number(new URL(OFFICE).port);
const other = port + 1;

test('local pages stay in the client; unsafe schemes never reach the OS', async () => {
  const contents = new EventEmitter();
  contents.setWindowOpenHandler = handler => { contents.open = handler; };
  const opened = [];
  protectContents(contents, async url => { opened.push(url); });
  for (const url of [`${OFFICE}/`, `${OFFICE}/boss/balatro-web/`]) {
    assert.equal(contents.open({ url }).action, 'allow');
  }
  const external = 'https://linear.app/example';
  assert.equal(contents.open({ url: external }).action, 'deny');
  assert.deepEqual(opened, [external]);
  contents.emit('will-redirect', { isMainFrame: false, url: external,
    preventDefault: () => assert.fail('embedded content must not be sent to the browser') }, external);
  assert.deepEqual(opened, [external]);
  for (const url of ['file:///etc/passwd', 'javascript:alert(1)', 'data:text/html,bad', 'herdr://pane',
    `http://user:password@127.0.0.1:${port}/`, 'invalid']) {
    assert.equal(destination(url), 'blocked');
    assert.equal(contents.open({ url }).action, 'deny');
  }
  assert.deepEqual(opened, [external]);
  for (const event of ['will-navigate', 'will-redirect']) {
    let prevented = false;
    contents.emit(event, { preventDefault: () => { prevented = true; } }, external);
    assert.equal(prevented, true);
  }
  assert.equal(destination(`http://127.0.0.1:${port}.evil.test/`), 'blocked');
  assert.equal(destination(`http://127.0.0.1:${other}/`), 'local');
  assert.equal(destination(`http://localhost:${port}/`), 'local');
  assert.equal(destination(`http://[::1]:${port}/`), 'local');
  assert.equal(destination('http://localhost.evil.test/'), 'external');
});

test('pointer lock belongs to the office, not external content; media access stays denied', () => {
  const session = { setPermissionCheckHandler: fn => { session.check = fn; },
    setPermissionRequestHandler: fn => { session.request = fn; } };
  configurePermissions(session);
  assert.equal(session.check(null, 'pointerLock', OFFICE), true);
  assert.equal(session.check(null, 'pointerLock', 'https://example.com'), false);
  assert.equal(session.check(null, 'pointerLock', `http://127.0.0.1:${other}`), false);
  assert.equal(session.check(null, 'media', OFFICE), false);
  assert.equal(session.check(null, 'clipboard-sanitized-write', OFFICE), true);
  assert.equal(session.check(null, 'clipboard-read', OFFICE), false);
  let result;
  session.request(null, 'pointerLock', value => { result = value; }, { requestingUrl: 'https://example.com/' });
  assert.equal(result, false);
});

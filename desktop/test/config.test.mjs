import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PORT, readDesktopConfig, userConfigFile } from '../config.mjs';

/** A `read` over a few named files; any other file is missing. */
const files = (all) => (file) => {
  if (!(file in all)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
  return all[file];
};

test('with nothing set the client opens the plugin\'s port and has no launchd job', () => {
  const config = readDesktopConfig({ env: {}, files: ['/nope/config.json'], read: files({}) });
  assert.equal(DEFAULT_PORT, 4650);
  assert.deepEqual(config, { port: 4650, url: 'http://127.0.0.1:4650', launchdLabel: undefined });
});

test('the port and the label come from the environment, then the data folder\'s file, then the built-in one', () => {
  const read = files({ '/a.json': '{"port":4610,"launchdLabel":"com.example.a"}', '/b.json': '{"port":4620,"launchdLabel":"com.example.b"}' });
  assert.deepEqual(readDesktopConfig({ env: {}, files: ['/a.json', '/b.json'], read }), { port: 4610, url: 'http://127.0.0.1:4610', launchdLabel: 'com.example.a' });
  assert.equal(readDesktopConfig({ env: {}, files: ['/missing.json', '/b.json'], read }).port, 4620);
  const env = { AGENT_OFFICE_DESKTOP_PORT: '4700', AGENT_OFFICE_DESKTOP_LAUNCHD_LABEL: 'com.example.env' };
  assert.deepEqual(readDesktopConfig({ env, files: ['/a.json', '/b.json'], read }), { port: 4700, url: 'http://127.0.0.1:4700', launchdLabel: 'com.example.env' });
});

test('a bad port or label is ignored, so it can neither break the address nor reach launchctl', () => {
  const env = { AGENT_OFFICE_DESKTOP_PORT: '70000', AGENT_OFFICE_DESKTOP_LAUNCHD_LABEL: 'x; rm -rf /' };
  assert.deepEqual(readDesktopConfig({ env, files: [], read: files({}) }), { port: 4650, url: 'http://127.0.0.1:4650', launchdLabel: undefined });
  for (const port of ['0', '-1', '4610.5', '4610/evil', 'abc', '']) assert.equal(readDesktopConfig({ env: { AGENT_OFFICE_DESKTOP_PORT: port }, files: [] }).port, 4650, port);
  const read = files({ '/c.json': '{"port":"4610@evil.example","launchdLabel":"../../etc"}', '/d.json': 'not json', '/e.json': '[1]' });
  for (const file of ['/c.json', '/d.json', '/e.json']) assert.deepEqual(readDesktopConfig({ env: {}, files: [file], read }), { port: 4650, url: 'http://127.0.0.1:4650', launchdLabel: undefined }, file);
});

test('the client\'s own config file is in its data folder unless the environment names another', () => {
  assert.equal(userConfigFile({}, '/Users/me'), '/Users/me/Library/Application Support/Agent 办公室/config.json');
  assert.equal(userConfigFile({ AGENT_OFFICE_DESKTOP_CONFIG: '/tmp/x.json' }, '/Users/me'), '/tmp/x.json');
});

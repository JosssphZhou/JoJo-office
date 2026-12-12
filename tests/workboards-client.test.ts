import test from 'node:test';
import assert from 'node:assert/strict';
import { startInstance, stopInstance } from '../scripts/verify-office/instances.mjs';
import { openClient } from '../scripts/verify-office/drive.mjs';

test('visitor work boards wait for a floor, then load its demo cards', async (t) => {
  const office = await startInstance({ mode: 'visitor' });
  t.after(() => stopInstance(office.port));
  const client = await openClient({ client: 'chromium', base: office.base, mode: 'visitor', language: 'en', size: [1440, 900], log: () => {} });
  t.after(() => client.close());
  const { page } = client;
  const requests: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/workboards') requests.push(request.url());
  });
  // Observe a complete navigation, including requests before the visitor enters.
  await page.reload();
  await page.locator('.charsel input[type=text]').fill('Demo Guest');
  const cards = page.waitForResponse((response) => new URL(response.url()).pathname === '/workboards' && !!new URL(response.url()).searchParams.get('floor') && response.status() === 200);
  await page.locator('.charsel button', { hasText: /进入办公室|Enter the office/ }).click();
  const response = await cards;
  const body = await response.json();
  assert.equal(body.demo, true);
  assert.ok(body.doing.length > 0, 'the entered floor has demo work cards');
  assert.ok(requests.some((url) => new URL(url).searchParams.get('floor')), 'the real floor is requested');
  assert.deepEqual(requests.filter((url) => !new URL(url).searchParams.get('floor')), [], 'no work-board request before the visitor has a floor');
});

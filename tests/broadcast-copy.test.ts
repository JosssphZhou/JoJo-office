import test from 'node:test';
import { toastCopy } from '../src/client/ui/toast-copy.js';
import { setLanguage } from '../src/client/i18n/index.js';
import assert from 'node:assert/strict';
import { mapNews } from '../src/server/ws/handlers/settings.js';
import { floorHandlers } from '../src/server/ws/handlers/floors.js';
import type { Ctx } from '../src/server/office/context.js';
import type { Client } from '../src/server/office/client.js';
import type { ServerMsg } from '../src/shared/protocol.js';

test('map and floor broadcasts send dictionary keys and separate user data', async () => {
  const messages: ServerMsg[] = [];
  let map = 'station', mapName = 'Space station';
  const ctx = {
    clients: new Map(),
    maps: { pick: () => map, state: () => ({}), plan: () => ({ name: mapName, icon: '🛰️' }) },
    broadcast: (m: ServerMsg) => messages.push(m),
    toastAll: (text: string) => messages.push({ t: 'toast', text, level: 'info' }),
    floorsChanged() {},
    building: { async add(_repo: string, _who: string, pending: (def: unknown) => void) { pending({repo:'org/demo'});return {repo:'org/demo',name:'demo',dir:'/tmp/demo'}; } },
    openFloor: () => ({id:'demo'}), sendTo() {},
  } as unknown as Ctx;
  const who = '验收 {0} $&';
  mapNews(ctx, 'office', who);
  await floorHandlers['floor.add'](ctx, {peer:{name:who}} as Client, {t:'floor.add',repo:'org/demo'});
  await new Promise(resolve => setImmediate(resolve));
  const toasts = messages.filter((m): m is Extract<ServerMsg,{t:'toast'}> => m.t==='toast');
  assert.deepEqual(toasts.map(m => m.text), ["{0} changed the building's map to {1}",'{0} is adding a floor for {1}','New floor: {0}, added by {1}']);
  assert.deepEqual(toasts.map(m => m.args), [[who,{key:'Space station'}],[who,'org/demo'],['demo',who]]);
  setLanguage('zh-CN');
  assert.deepEqual(toasts.map(toastCopy), [`${who} 把办公楼地图改为太空站`, `${who} 正在为 org/demo 添加楼层`, `新楼层：demo，由 ${who} 添加`]);
  setLanguage('en');
  assert.equal(toastCopy(toasts[0]), `${who} changed the building's map to Space station`);
  map = 'my-map'; mapName = 'Office';
  mapNews(ctx, 'station', who);
  setLanguage('zh-CN');
  assert.equal(toastCopy(messages.at(-1) as Extract<ServerMsg, {t:'toast'}>), `${who} 把办公楼地图改为Office`, 'a custom map name is user content');
  setLanguage('en');

});

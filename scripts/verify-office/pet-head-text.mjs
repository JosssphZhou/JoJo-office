// Real rendered bubbles with controlled dog messages in an isolated office. Never drives 4610.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { enter, openClient } from './drive.mjs';
import { startInstance, stopInstance, listener } from './instances.mjs';

const out = path.resolve(process.argv[2] ?? `/tmp/pet-head-text-${Date.now()}`);
mkdirSync(out, { recursive: false });
const report = { result: 'FAIL', data: '隔离办公室；心情和动作消息为模拟数据，画面、计时、输入及气泡使用真实代码', steps: [], checks: [] };
let instance, client, page;
const check = (name, ok) => {
  report.checks.push({ name, ok });
  if (!ok) throw new Error(name);
};
const shown = () => page.evaluate(() => window.__office.dog.bubbles.said
  .filter(b => b.sprite.visible && b.sprite.material.opacity > .9).map(b => b.sprite.userData.text));
const waitForText = text => page.waitForFunction(text => window.__office.dog.bubbles.said
  .some(b => b.sprite.visible && b.sprite.material.opacity > .9 && b.sprite.userData.text === text), text, { timeout: 60_000, polling: 250 });
const shot = async name => {
  const file = path.join(out, `${report.steps.length + 1}-${name}.png`);
  const at = new Date().toISOString(), visible = await shown();
  await page.screenshot({ path: file });
  report.steps.push({ name, file, at, shown: visible });
};
const state = (act, mood) => page.evaluate(({ act, mood }) => {
  const d = window.__headDog;
  d.act = act;
  if (mood) d.feeling = { mood, trigger: 'routine', place: 'stay', confidence: 1 };
  window.__headApply({ t: 'dog', dog: structuredClone(d) });
}, { act, mood });

try {
  instance = await startInstance({ workers: 2 });
  client = await openClient({ client: 'chromium', base: instance.base, mode: 'herdr', size: [1280, 800], log: console.log });
  page = client.page;
  await enter(page, 'herdr', console.log);
  await page.keyboard.press('Tab');
  await page.getByRole('menuitem', { name: /设置|Settings/ }).press('Enter');
  await page.getByRole('radio', { name: /第一人称|First person/ }).press('Enter');
  await page.locator('.settings .close').press('Enter');
  await page.waitForFunction(() => window.__office.player.view === 'first');
  await page.waitForFunction(() => window.__office?.dog.root.visible);
  await page.evaluate(() => {
    const o = window.__office;
    // Freeze only this client's dog messages. The server and other clients are untouched.
    window.__headApply = o.store.apply.bind(o.store);
    o.store.apply = msg => { if (msg.t !== 'dog') window.__headApply(msg); };
    o.store.dog = null; o.store.emit('dog');
    window.__headDog = { name: '不理', coat: 7, breed: 'corgi_long', path: [[0, 0]], speed: 1, elapsed: 0, act: 'sit' };
    const p = o.player;
    p.clearKeys();
    p.pos.set(0, 0, 2); p.vy = 0; p.facing = Math.PI; p.camYaw = 0;
    p.lookPitch = -.55; p.updateCamera(true);
  });
  await state('sit', 'happy');
  await waitForText('有好消息，我摇尾巴啦');
  check('十次关键词摇尾巴不替换心情文字', await page.evaluate(() => {
    const b = window.__office.dog.bubbles;
    const before = b.said.find(x => x.kind === 'mood');
    for (let i = 0; i < 10; i++) for (const act of ['wag', 'sit']) {
      window.__headDog.act = act;
      window.__headApply({ t: 'dog', dog: structuredClone(window.__headDog) });
    }
    return before === b.said.find(x => x.kind === 'mood') && before.sprite.userData.text === '有好消息，我摇尾巴啦';
  }));
  await shot('新心情');
  await state('lie');
  await waitForText('趴着休息');
  await shot('趴着休息');
  await state('lie', 'bored');
  await waitForText('怎么都没人，大家去哪了');
  await shot('不同心情');
  await state('sniff');
  await waitForText('到处闻闻');
  await shot('到处闻闻');
  check('状态轮换后最多一个可见的头顶气泡', (await shown()).length <= 1);
  // A failed request through the actual P/input flow still hides the ambient bubble.
  await page.route('**/api/pets/buli/chat', route => route.abort('connectionreset'));
  await page.keyboard.press('KeyP');
  await page.locator('.buli-input').fill('不理');
  await page.locator('.buli-input').press('Enter');
  await page.waitForFunction(() => document.querySelector('.buli-bubble')?.dataset.look === 'asleep', null, { timeout: 30_000 });
  await page.waitForFunction(() => window.__office.dog.bubbles.said.every(b => !b.sprite.visible));
  await shot('请求失败显示睡着');
  check('失败回复仍有睡着文字', !!(await page.locator('.buli-line').innerText()));
  await page.keyboard.press('Escape');
  await page.locator('.buli-bar').waitFor({ state: 'detached' });
  check('关闭失败回复后能继续控制人物', await page.evaluate(() => window.__office.player.enabled));
  report.result = 'PASS';
} catch (error) {
  report.error = error.message;
  if (page) await shot('失败画面').catch(() => {});
} finally {
  if (client) await client.close();
  if (instance) report.cleanup = { ...(await stopInstance(instance.port)), listenerAfter: listener(instance.port) ?? null };
  writeFileSync(path.join(out, '清单.json'), JSON.stringify(report, null, 2));
  console.log(`${report.result}: ${out}`);
  process.exitCode = report.result === 'PASS' ? 0 : 1;
}

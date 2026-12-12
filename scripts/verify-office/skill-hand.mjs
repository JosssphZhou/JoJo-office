// End-to-end skill cards on the main conversation's card (src/client/features/skill-hand): a throwaway herdr office with the
// owl, real Z and E, real mouse drags. A card played onto the card's terminal reaches the simulated main pane as its
// command and a space; one let go outside, on the card's frame beside its name plate, or played while the pane waits on a
// choice, reaches nothing. Then the card's own features one
// by one, an employee's card, and a visitor office. The panes and their input receiver are simulated (terminal.ts).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { enter, openClient, runStep, watchErrors } from './drive.mjs';
import { doctorInstance, listener, startInstance, stopInstance } from './instances.mjs';
import { setMainPane } from './main-pane.mjs';

// Wide enough for the simulated pane's 100 columns at the terminal's 24 px, so the card opens at its own font.
const SIZE = [1920, 1080];

export async function verifySkillHand(args) {
  const at = args.indexOf('--out');
  assert.ok(at >= 0 && args[at + 1], '--out 新目录 is required');
  const out = path.resolve(args[at + 1]);
  mkdirSync(path.dirname(out), { recursive: true }); mkdirSync(out);
  const report = { result: 'FAIL', startedAt: new Date().toISOString(), checks: [], shots: [], errors: [], sent: [],
    boundary: '一次性 herdr 模拟办公室（开 owl），窗格和输入接收端是模拟的（scripts/verify-office/terminal.ts）；进门、Z、E、拖牌、拖窗口、点按钮都是无头 Chromium 里的真实鼠标键盘；呼唤前的站位用调试入口；局域网访客一项用调试入口把页面标成访客' };
  let entry, visitor, client, page;
  const check = (name, ok, detail) => { report.checks.push({ name, ok: !!ok, ...(detail === undefined ? {} : { detail }) }); console.log(`${ok ? '通过' : '不通过'}：${name}${detail === undefined ? '' : `：${JSON.stringify(detail)}`}`); assert.ok(ok, name); };
  const shot = async (name) => { const file = path.join(out, `${name}.png`); await page.screenshot({ path: file }); report.shots.push(file); return file; };
  const burst = async (name, ms) => { const start = Date.now(); while (Date.now() - start < ms) await shot(`${name}-${String(Date.now() - start).padStart(4, '0')}ms`); };
  const inputs = () => report.sent.filter((m) => m.t === 'live.input');
  const actions = () => (existsSync(path.join(entry.home, 'terminal-actions.jsonl')) ? readFileSync(path.join(entry.home, 'terminal-actions.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  // The middle of what shows of it: a card's foot is under the bottom of the screen.
  const center = async (sel) => { const b = await page.locator(sel).first().boundingBox(); return { x: b.x + b.width / 2, y: Math.min(b.y + b.height / 2, SIZE[1] - 50), b }; };
  const lookAround = () => page.waitForFunction(() => window.__office.player.enabled && !!document.pointerLockElement, null, { timeout: 5000 }).then(() => true, () => false);
  /** Z, wait for the owl at your side, E: the main conversation's card, its terminal showing. */
  const openMain = async () => {
    // Still by you a while after its card closed, Z would send it home (owl/summon.ts): then E alone opens the card.
    if (await page.evaluate(() => window.__owl?.call.phase) !== 'beside') await page.keyboard.press('KeyZ');
    await page.waitForFunction(() => window.__owl?.call.phase === 'beside', null, { timeout: 10_000 });
    await page.keyboard.press('KeyE');
    await page.locator('.staff-card.main-card').waitFor({ timeout: 5000 });
    await page.waitForFunction(() => document.querySelector('.staff-card .live-view')?.dataset.ready === 'true', null, { timeout: 8000 });
    await page.waitForTimeout(900);
  };
  /** A real drag of the card for `command` to `to`, in steps, with pictures while it is held over the card. */
  const drag = async (command, to, name) => {
    const from = await center(`.skill-card[data-command="${command}"]`);
    await page.mouse.move(from.x, from.y, { steps: 4 });
    await page.waitForTimeout(350);
    await page.mouse.down();
    await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2 + 40, { steps: 10 });
    await page.mouse.move(to.x, to.y, { steps: 10 });
    await page.waitForTimeout(250);
    await shot(`${name}-拖动中`);
    // Only the terminal lights up: the card's own frame never does.
    const target = await page.evaluate(() => { const box = document.querySelector('.staff-card .term-box'), card = document.querySelector('.staff-card'); return { ring: box?.classList.contains('skill-target'), refused: box?.classList.contains('skill-refused'), card: card?.classList.contains('skill-target') || card?.classList.contains('skill-refused') }; });
    await page.mouse.up();
    await burst(`${name}-松手`, 900);
    return target;
  };
  try {
    if (process.platform === 'darwin') {
      report.memory = execFileSync('memory_pressure', { encoding: 'utf8' }).trim().split('\n').at(-1);
      check('浏览器启动前空闲内存至少 30%', Number(/(\d+)%/.exec(report.memory)?.[1]) >= 30, report.memory);
    }
    entry = await startInstance({ features: { owl: true } });
    report.port = entry.port;
    check('一次性办公室自检通过', (await doctorInstance(entry.port)).ok);
    client = await openClient({ client: 'chromium', base: entry.base, mode: 'herdr', size: SIZE, log: console.log,
      contextOptions: { recordVideo: { dir: path.join(out, '录屏'), size: { width: SIZE[0], height: SIZE[1] } } } });
    page = client.page;
    watchErrors(page, report.errors);
    page.on('websocket', (ws) => ws.on('framesent', (e) => { try { const m = JSON.parse(String(e.payload)); if (['live.input', 'desk.jump', 'live.open', 'live.close'].includes(m.t)) report.sent.push({ at: new Date().toISOString(), ...m }); } catch { /* not ours */ } }));
    await page.reload();
    await enter(page, 'herdr', console.log);
    report.webgl = await page.evaluate(() => { const gl = window.__office.renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info'); return { renderer: gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER), dpr: devicePixelRatio, viewport: [innerWidth, innerHeight] }; });
    check('实际像素比为 2', report.webgl.dpr === 2);
    const main = await page.evaluate(() => window.__office.store.owl?.workerId);
    check('认出了模拟的主对话', !!main, main);

    // The hand comes with the main card.
    await runStep(page, { at: '0,2', floor: '大厅', view: 'first', press: [], click: [], wait: 0, shot: '00-大厅' }, out, 0, console.log);
    await openMain();
    await shot('01-主对话卡片和手牌');
    const dealt = await page.evaluate(() => [...document.querySelectorAll('.skill-card')].map((c) => ({ name: c.querySelector('.skill-name').textContent, command: c.dataset.command })));
    check('手牌是清单里的 8 张，按顺序', dealt.map((c) => c.name).join() === '交接,追问,写规格,审查,找路线,边问边记,二次意见,查故障', dealt);
    check('牌面上没有「·」', !(await page.locator('.skill-hand').innerText()).includes('·'));

    // Held up under the pointer: lifted, enlarged, its line over it.
    const spec = await center('.skill-card[data-command="/to-spec"]');
    await page.mouse.move(spec.x, spec.y, { steps: 6 });
    await page.waitForTimeout(500);
    await shot('02-悬停写规格');
    const held = await page.evaluate(() => ({ held: document.querySelector('.skill-card[data-command="/to-spec"]').classList.contains('held'), tip: document.querySelector('.skill-tip.on')?.textContent }));
    check('悬停时这张牌抬起放大，显示说明', held.held && held.tip === '把讨论好的内容写成规格', held);
    const lifted = (await page.locator('.skill-card[data-command="/to-spec"]').boundingBox());
    check('悬停的牌比原来大', lifted.height > spec.b.height * 1.3, { before: spec.b.height, after: lifted.height });

    // Played onto the card: the command and a space reach the pane, without Enter.
    const term = await center('.staff-card .term-box');
    const before = { inputs: inputs().length, actions: actions().length };
    const target = await drag('/to-spec', term, '03-写规格');
    check('拖到终端上时终端亮起绿框，卡片外框不亮', target.ring && !target.refused && !target.card, target);
    await page.waitForFunction(() => document.querySelector('.staff-card .live-view')?.screenText?.().includes('输入已收到：/to-spec'), null, { timeout: 5000 });
    await page.waitForTimeout(400);
    await shot('04-窗格收到写规格');
    const sent = inputs().slice(before.inputs);
    check('浏览器发出一条 live.input，内容是「/to-spec 」', sent.length === 1 && sent[0].data === '/to-spec ' && sent[0].workerId === main, sent);
    const got = actions().slice(before.actions);
    report.paneReceived = got;
    check('模拟主对话窗格收到「/to-spec 」，没有回车', got.length === 1 && got[0].args[1] === 'send-text' && got[0].args.slice(3).join('') === '/to-spec ' && !got.some((a) => a.args[1] === 'send-keys'), got);
    report.paneScreen = await page.evaluate(() => document.querySelector('.staff-card .live-view').screenText().split('\n').filter((l) => l.includes('输入已收到')));
    check('牌打出后回到手里', await page.locator('.skill-card[data-command="/to-spec"]').isVisible());

    // Let go outside: back into the hand, nothing typed.
    const n1 = { inputs: inputs().length, actions: actions().length };
    const win = await page.locator('.staff-card').boundingBox();
    check('卡片在手牌上方，手牌不盖住卡片', win.y + win.height <= (await page.locator('.skill-card[data-command="/code-review"]').boundingBox()).y, win);
    await drag('/code-review', win.x > 120 ? { x: win.x / 2, y: win.y + win.height / 2 } : { x: win.x + win.width / 2, y: Math.max(8, win.y - 36) }, '05-审查拖到外面');
    await page.waitForTimeout(400);
    await shot('06-审查飞回手里');
    check('拖到外面松手，什么都没发', inputs().length === n1.inputs && actions().length === n1.actions);

    // Let go on the card's frame beside its name plate: inside the card but not its terminal, so back into the hand,
    // nothing typed, and nothing lit while it is held there.
    const plate = await page.locator('.main-card-plaque').boundingBox();
    const edge = { x: plate.x + plate.width + 40, y: plate.y + plate.height / 2 };
    const under = await page.evaluate(({ x, y }) => { const el = document.elementFromPoint(x, y); return { tag: el?.className?.toString() ?? null, card: !!el?.closest('.staff-card'), term: !!el?.closest('.term-box') }; }, edge);
    check('外框松手点在卡片里、不在终端里', under.card && !under.term, { edge, under });
    const n15 = { inputs: inputs().length, actions: actions().length };
    const onFrame = await drag('/grilling', edge, '06b-追问拖到外框');
    await page.waitForTimeout(400);
    await shot('06c-追问从外框飞回手里');
    check('拖到外框上时终端和卡片都不亮', !onFrame.ring && !onFrame.refused && !onFrame.card, onFrame);
    check('拖到外框松手，什么都没发', inputs().length === n15.inputs && actions().length === n15.actions, { sent: inputs().slice(n15.inputs), got: actions().slice(n15.actions) });
    check('从外框飞回的牌回到手里', await page.locator('.skill-card[data-command="/grilling"]').isVisible());

    // While the pane waits on a choice: the card is turned down.
    setMainPane(entry, 'blocked');
    await page.locator('.staff-card .staff-chip.needs_input').waitFor({ timeout: 8000 });
    const n2 = { inputs: inputs().length, actions: actions().length };
    const refused = await drag('/handoff', term, '07-等待输入时拖交接');
    await page.waitForTimeout(500);
    await shot('08-等待输入时牌飞回');
    check('等待输入时终端亮红框', refused.ring && refused.refused && !refused.card, refused);
    check('等待输入时拖进去，窗格什么都没收到', inputs().length === n2.inputs && actions().length === n2.actions);
    setMainPane(entry, 'idle');
    await page.waitForFunction(() => !document.querySelector('.staff-card .staff-chip.needs_input'), null, { timeout: 8000 });

    // The card's own features.
    report.font = await page.evaluate(() => document.querySelector('.staff-card .live-view').dataset.font);
    check('终端字号 24', report.font === '24', report.font);
    const box0 = await page.locator('.staff-card').boundingBox();
    const plaque = await page.locator('.main-card-plaque').boundingBox();
    const grip = { x: plaque.x + plaque.width + 40, y: plaque.y + plaque.height - 6 };
    await page.mouse.move(grip.x, grip.y); await page.mouse.down(); await page.mouse.move(grip.x - 200, grip.y + 40, { steps: 12 }); await page.mouse.up();
    await page.waitForTimeout(300);
    const box1 = await page.locator('.staff-card').boundingBox();
    check('拖标题栏移动窗口', Math.round(box0.x - box1.x) === 200 && Math.round(box1.y - box0.y) === 40, { box0, box1 });
    await page.mouse.move(box1.x + 2, box1.y + box1.height / 2); await page.mouse.down(); await page.mouse.move(box1.x - 120, box1.y + box1.height / 2, { steps: 12 }); await page.mouse.up();
    await page.waitForTimeout(300);
    const box2 = await page.locator('.staff-card').boundingBox();
    check('拖左边改大小', Math.round(box2.width - box1.width) === 122 && Math.round(box1.x - box2.x) === 122, { box1, box2 });
    check('移动和改大小以后字号仍是 24', await page.evaluate(() => document.querySelector('.staff-card .live-view').dataset.font) === '24');
    await shot('09-移动和改大小以后');
    await page.locator('.staff-card .close').click();
    check('✕ 关闭后直接回到鼠标视角', await lookAround());
    check('卡片关掉，手牌一起收起', (await page.locator('.skill-hand').count()) === 0);
    await openMain();
    const box3 = await page.locator('.staff-card').boundingBox();
    check('重开记住位置和大小', ['x', 'y', 'width', 'height'].every((k) => Math.abs(box3[k] - box2[k]) < 1), { box2, box3 });
    await page.mouse.dblclick(grip.x - 200 - 122, grip.y + 40);
    await page.waitForTimeout(400);
    const restored = await page.evaluate(() => ({ placed: document.querySelector('.staff-card').classList.contains('placed'), saved: localStorage.getItem('agent-office.term-window') }));
    check('双击标题栏恢复默认', !restored.placed && restored.saved === null, restored);
    await shot('10-双击恢复');
    const jumps = report.sent.filter((m) => m.t === 'desk.jump').length;
    await page.locator('.staff-card footer .btn.primary').click();
    await page.waitForTimeout(500);
    check('「打开终端窗口」发出 desk.jump', report.sent.filter((m) => m.t === 'desk.jump' && m.workerId === main).length === jumps + 1);
    await page.keyboard.press('Escape');
    check('Esc 关闭后直接回到鼠标视角', await lookAround() && (await page.locator('.staff-card').count()) === 0);
    // Typing into the terminal still works on the new frame.
    await openMain();
    const n3 = inputs().length;
    await page.locator('.staff-card .live-view .xterm-screen').click();
    await page.keyboard.insertText('实时终端');
    await page.waitForFunction(() => document.querySelector('.staff-card .live-view')?.screenText?.().includes('实时终端'), null, { timeout: 5000 });
    check('点终端直接打字，窗格收到', inputs().slice(n3).some((m) => m.data === '实时终端'));
    await shot('11-实时终端打字');
    await page.locator('.staff-card .close').click();
    await lookAround();

    // An employee's card is unchanged and has no hand.
    const plain = await runStep(page, { at: '长桌', card: 'a02', press: [], click: [], wait: 0.5, shot: '12-普通员工卡片' }, out, 12, console.log);
    report.shots.push(...plain.shots);
    check('普通员工卡片没有游戏外框，也没有手牌', (await page.locator('.staff-card').count()) === 1 && (await page.locator('.staff-card.main-card, .main-card-plaque').count()) === 0 && (await page.locator('.skill-hand').count()) === 0);
    await page.keyboard.press('Escape');
    await lookAround();

    // A visitor let in on the LAN (store.me.visitor, set through the debug handle on this page): the main card has no hand.
    await runStep(page, { at: '0,2', floor: '大厅', view: 'first', press: [], click: [], wait: 0, shot: '13-大厅' }, out, 13, console.log);
    // Z is the boss's key, so the owl is called first and the page marked a visitor once it is beside you.
    await page.keyboard.press('KeyZ');
    await page.waitForFunction(() => window.__owl?.call.phase === 'beside', null, { timeout: 10_000 });
    await page.evaluate(() => { window.__office.store.me.visitor = true; });
    await page.keyboard.press('KeyE');
    await page.locator('.staff-card.main-card').waitFor({ timeout: 5000 });
    await page.waitForTimeout(800);
    await shot('14-局域网访客的主对话卡片');
    check('局域网访客打开主对话卡片也没有手牌', (await page.locator('.skill-hand').count()) === 0);
    await page.locator('.staff-card .close').click();
    await page.evaluate(() => { window.__office.store.me.visitor = false; });

    // The visitor office: no owl, so no main card, and an employee's card has no hand.
    report.video = await page.video()?.path();
    await client.close(); client = undefined;
    if (existsSync(path.join(entry.home, 'terminal-actions.jsonl'))) writeFileSync(path.join(out, '终端输入.jsonl'), readFileSync(path.join(entry.home, 'terminal-actions.jsonl')));
    writeFileSync(path.join(out, '服务端.log'), readFileSync(entry.log));
    const first = entry; entry = undefined;
    report.cleanup = { ...await stopInstance(first.port), listenerAfter: listener(first.port) ?? null };
    if (!report.cleanup.processGone || !report.cleanup.portFree || !report.cleanup.homeRemoved) throw new Error('第一个实例没有收干净');
    visitor = await startInstance({ mode: 'visitor' });
    client = await openClient({ client: 'chromium', base: visitor.base, mode: 'visitor', size: SIZE, log: console.log });
    page = client.page;
    watchErrors(page, report.errors);
    await enter(page, 'visitor', console.log);
    // The demo's main conversation walks about its lobby (visitor/demo), so a seated one there is opened instead.
    const seen = await runStep(page, { at: '0,2', floor: '大厅', card: 'Iris', press: [], click: [], wait: 0, shot: '15-访客办公室的员工卡片' }, out, 15, console.log);
    report.shots.push(...seen.shots);
    const shown = await page.evaluate(() => ({ owl: window.__office.store.owl ?? null, cards: document.querySelectorAll('.staff-card').length, framed: document.querySelectorAll('.staff-card.main-card').length, hand: document.querySelectorAll('.skill-hand, .skill-card').length }));
    // A demo member stopping by to say hello can close the card again before the picture, so the card itself is not required.
    check('访客办公室没有信鸮，没有游戏外框，也没有手牌', shown.owl === null && shown.framed === 0 && shown.hand === 0, shown);
    report.result = 'PASS';
  } catch (e) {
    report.failure = e.stack; if (page) await shot('失败时画面').catch(() => {}); process.exitCode = 1;
  } finally {
    report.video ??= page ? await page.video()?.path().catch(() => undefined) : undefined;
    await client?.close(); report.browserClosed = !!client;
    if (entry) {
      if (existsSync(entry.log)) writeFileSync(path.join(out, '服务端.log'), readFileSync(entry.log));
      if (existsSync(path.join(entry.home, 'terminal-actions.jsonl'))) writeFileSync(path.join(out, '终端输入.jsonl'), readFileSync(path.join(entry.home, 'terminal-actions.jsonl')));
      report.cleanup = { ...await stopInstance(entry.port), listenerAfter: listener(entry.port) ?? null };
      if (!report.cleanup.processGone || !report.cleanup.portFree || !report.cleanup.homeRemoved) { report.result = 'FAIL'; process.exitCode = 1; }
    }
    if (visitor) report.visitorCleanup = { ...await stopInstance(visitor.port), listenerAfter: listener(visitor.port) ?? null };
    if (report.visitorCleanup && (!report.visitorCleanup.processGone || !report.visitorCleanup.portFree || !report.visitorCleanup.homeRemoved)) { report.result = 'FAIL'; process.exitCode = 1; }
    report.finishedAt = new Date().toISOString(); writeFileSync(path.join(out, '清单.json'), JSON.stringify(report, null, 2));
    console.log(`${report.result} ${out}`);
  }
}

// One command for proving a change in the office by running it: start a throwaway office on a free port
// with simulated data, walk the king to a place, do what a person would (E, a staff card, the menu, a key),
// take 2x pictures, then stop the office and remove its folder, leaving the pictures. See docs/verify-office.md.
//   npm run verify -- [run] [options] --at 长桌 --card a02 --at 阁楼
//   npm run verify -- start [options]      starts one and leaves it running (then run --port, doctor, stop)
//   npm run verify -- doctor [--port N]    is the registered office ours, is the port ours, does the page load clean
//   npm run verify -- stop [--port N | --all]
//   npm run verify -- places
//   npm run verify -- main-pane <idle|working|blocked|done> [--port N]   the simulated main conversation's status
//   npm run verify -- close-pane <name> [--port N]   closes a simulated pane, as closing it in herdr does (主对话: the main conversation)
//   npm run verify -- merge <number>[:<branch>] [--port N]   the simulated gh says a pull request merged
//   npm run verify -- grill open|focus|spec <name> [label] [main|N] [nofile] [--port N]   a simulated grilling pane (verify-office/grill-pane.mjs)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEBUG_NOTE, desktopAllowed, enter, openClient, runStep, watchErrors } from './verify-office/drive.mjs';
import { doctorInstance, entries, listener, readEntry, startInstance, stopInstance } from './verify-office/instances.mjs';
import { PLACES } from './verify-office/places.ts';
import { closePane, mergePr, setMainPane } from './verify-office/main-pane.mjs';
import { grillCommand } from './verify-office/grill-pane.mjs';
import { checkOwlTerminals, watchOwlTerminal } from './verify-office/owl-terminal.mjs';

const FEATURES = ['owl', 'mailbox', 'bossOffice', 'doraemon', 'robot', 'dogPack', 'counselor', 'workBoards'];
const ROBOT_STATES = ['在听', '在说', '待机', '离线'];
const COMMANDS = ['castle-decide', 'run', 'start', 'doctor', 'stop', 'places', 'main-pane', 'close-pane', 'merge', 'grill', 'owl-terminal', 'dispatch-judgement'];

/** The command line: options before the first --at are the run's, each --at starts a step with its own. */
/**
 * Who to answer first (server/waiting-first/): `jev` asks the real model with the key the command in
 * AGENT_OFFICE_PET_JEV_KEY_COMMAND prints, as the office does; `词:把握` answers in its place, picking
 * the raised hand whose name or task has that word in it, that sure.
 */
function waitingFirstOf(v) {
  if (v === 'jev') {
    const keyCommand = process.env.AGENT_OFFICE_PET_JEV_KEY_COMMAND;
    if (!keyCommand) throw new Error('--waiting-first jev 要先设 AGENT_OFFICE_PET_JEV_KEY_COMMAND（打印密钥的命令，例如从钥匙串读）');
    // The one key a verify office may use, asked for by name: the command runs with your own HOME, since the office's is an empty folder (see instanceEnv).
    return { real: true, keyCommand: `HOME='${os.homedir().replace(/'/g, "'\\''")}' ${keyCommand}` };
  }
  const at = v.lastIndexOf(':');
  const confidence = Number(v.slice(at + 1));
  if (at < 1 || !(confidence >= 0 && confidence <= 1)) throw new Error('--waiting-first 要 jev，或「词:把握」，例如 登录:0.95');
  return { pick: v.slice(0, at), confidence };
}

function parse(argv) {
  const args = [...argv];
  const command = COMMANDS.includes(args[0]) ? args.shift() : 'run';
  const status = command === 'main-pane' || command === 'close-pane' || command === 'merge' || command === 'grill' ? args.shift() : undefined;
  // grill's words up to the first option: the pane's name, its label, where it is, nofile.
  const words = [];
  while (command === 'grill' && args.length && !args[0].startsWith('--')) words.push(args.shift());
  const o = { command, status, words, mode: 'herdr', workers: 6, projects: 1, screen: [100, 30], features: ['owl'], briefings: undefined, pin: undefined, titles: undefined, language: 'zh-CN', client: 'chromium', size: [1440, 900], query: '', out: undefined, port: undefined, keep: false, all: false, anyway: false, steps: [] };
  let step;
  const need = (flag) => { const v = args.shift(); if (v === undefined || v.startsWith('--')) throw new Error(`${flag} 后面要跟一个值`); return v; };
  const number = (flag) => { const n = Number(need(flag)); if (!Number.isFinite(n) || n < 0) throw new Error(`${flag} 要一个数`); return n; };
  const stepFlag = (flag) => { if (!step) { step = newStep(); o.steps.push(step); } return step; };
  const newStep = (at) => ({ at, floor: undefined, face: undefined, pitch: undefined, view: undefined, card: undefined, menu: false, press: [], click: [], wait: 1.5, every: 0, for: 0, shot: undefined });
  while (args.length) {
    const flag = args.shift();
    switch (flag) {
      case '--mode': o.mode = need(flag); if (!['herdr', 'visitor'].includes(o.mode)) throw new Error('--mode 只有 herdr 和 visitor'); break;
      case '--workers': o.workers = number(flag); break;
      case '--projects': o.projects = Math.max(1, number(flag)); break;
      case '--features': o.features = need(flag).split(',').filter(Boolean); for (const f of o.features) if (!FEATURES.includes(f)) throw new Error(`--features 只认 ${FEATURES.join(',')}`); break;
      case '--dispatch-events': o.dispatchEvents = path.resolve(need(flag)); break;
      case '--dispatch-targets': o.dispatchTargets = need(flag).split(',').map(t => t.trim()).filter(Boolean); break;
      case '--briefings': o.briefings = path.resolve(need(flag)); break;
      case '--pin': o.pin = need(flag); break;
      case '--robot': o.robot = need(flag); if (!ROBOT_STATES.includes(o.robot)) throw new Error(`--robot 只认 ${ROBOT_STATES.join('、')}`); break;
      case '--titles': o.titles = need(flag).split(',').map((t) => t.trim()).filter(Boolean); break;
      case '--merged': o.merged = path.resolve(need(flag)); break;
      case '--waiting-first': o.waitingFirst = waitingFirstOf(need(flag)); break;
      case '--language': o.language = need(flag); if (!['zh-CN', 'en'].includes(o.language)) throw new Error('--language 只有 zh-CN 和 en'); break;
      case '--client': o.client = need(flag); if (!['chromium', 'desktop'].includes(o.client)) throw new Error('--client 只有 chromium 和 desktop'); break;
      case '--size': o.size = need(flag).split('x').map(Number); break;
      case '--query': o.query = need(flag).replace(/^\?/, ''); break;
      case '--screen': o.screen = need(flag).split('x').map(Number); if (o.screen.length !== 2 || !o.screen.every((n) => Number.isInteger(n) && n >= 4 && n <= 400)) throw new Error('--screen 要「列x行」，例如 79x45'); break;
      case '--out': o.out = path.resolve(need(flag)); break;
      case '--port': o.port = number(flag); break;
      case '--keep': o.keep = true; break;
      case '--all': o.all = true; break;
      case '--desktop-anyway': o.anyway = true; break;
      case '--at': step = newStep(need(flag)); o.steps.push(step); break;
      case '--floor': stepFlag().floor = need(flag); break;
      case '--face': stepFlag().face = need(flag); break;
      case '--pitch': { const v = Number(need(flag)); if (!Number.isFinite(v)) throw new Error('--pitch 要一个数（弧度）'); stepFlag().pitch = v; break; }
      case '--view': stepFlag().view = need(flag); if (!['first', 'third'].includes(step.view)) throw new Error('--view 只有 first 和 third'); break;
      case '--card': stepFlag().card = need(flag); break;
      case '--menu': stepFlag().menu = true; break;
      case '--press': stepFlag().press.push(need(flag)); break;
      case '--click': stepFlag().click.push(need(flag).split(',').map(Number)); break;
      case '--wait': stepFlag().wait = number(flag); break;
      case '--every': stepFlag().every = number(flag); break;
      case '--for': stepFlag().for = number(flag); break;
      case '--shot': stepFlag().shot = need(flag); break;
      default: throw new Error(`不认识的参数 ${flag}；说明在 docs/verify-office.md`);
    }
  }
  for (const s of o.steps) if (s.every && !s.for) s.for = 5;
  if (o.language !== 'zh-CN' && o.client === 'desktop') throw new Error('--language 只接 --client chromium');
  if (o.titles && o.mode === 'visitor') throw new Error('访客模式不接 --titles：用它自带的演示数据');
  if (o.query && o.client === 'desktop') throw new Error('--query 只接 --client chromium：桌面客户端自己定地址');
  if (o.dispatchEvents && o.mode !== 'herdr') throw new Error('--dispatch-events 只接 herdr 模式');
  if (o.merged && o.mode !== 'herdr') throw new Error('--merged 只接 herdr 模式：访客模式没有合并');
  if (o.dispatchTargets && !o.dispatchEvents) throw new Error('--dispatch-targets 需要 --dispatch-events');
  if (o.pin && !o.briefings) throw new Error('--pin 要和 --briefings 一起用');
  if (o.mode === 'visitor' && o.waitingFirst) throw new Error('访客模式不接 --waiting-first');
  if (o.mode === 'visitor' && o.briefings) throw new Error('访客模式没有投影幕，不接 --briefings');
  if (o.mode === 'visitor' && o.features.length && argv.includes('--features')) throw new Error('访客模式不接 --features：功能由访客模式自己定');
  return o;
}

/** The projector's folder and pin for the instance, the dispatch records and the merged pull requests: only what --briefings, --pin, --dispatch-events and --merged say. */
const filmsOf = (o) => ({ ...(o.briefings ? { briefings: o.briefings, pin: o.pin } : {}), ...(o.dispatchEvents ? { dispatchEvents: o.dispatchEvents, dispatchTargets: o.dispatchTargets } : {}), ...(o.merged ? { merged: o.merged } : {}) });
const featuresOf = (o) => (o.mode === 'visitor' ? {} : { king: '国王', ...Object.fromEntries(o.features.map((f) => [f, true])), ...(o.robot ? { robot: true } : {}), ...(o.features.includes('counselor') ? { counselorName: 'Teacher Lu' } : {}), ...(o.briefings ? { projector: true } : {}) });
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

async function doctor(port, { page } = {}) {
  const report = await doctorInstance(port);
  if (report.ok) {
    // The page: loads into the office and says nothing wrong for three seconds.
    const errors = [];
    const own = page ? undefined : await openClient({ client: 'chromium', base: report.entry.base, mode: report.entry.mode, size: [1280, 800], log: () => {} });
    const p = page ?? own.page;
    if (own) watchErrors(p, errors);
    try {
      if (own && report.entry.mode === 'visitor') {
        await p.locator('.charsel input[type=text]').fill('自检');
        await p.locator('.charsel button', { hasText: '进入办公室' }).click();
      }
      await p.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading'), null, { timeout: 90_000 });
      await p.waitForTimeout(3000);
      report.checks.push({ name: '页面没有报错', ok: errors.length === 0, detail: errors.length ? errors.slice(0, 5).join(' | ') : '进了办公室，3 秒内没有页面错误和控制台错误' });
    } catch (e) {
      report.checks.push({ name: '页面没有报错', ok: false, detail: `页面没进办公室：${e.message.split('\n')[0]}` });
    } finally {
      await own?.close();
    }
    report.ok = report.checks.every((c) => c.ok);
  }
  for (const c of report.checks) console.log(`${c.ok ? '通过' : '不通过'}  ${c.name}：${c.detail}`);
  return report;
}

async function main() {
  const started = performance.now();
  if (process.argv[2] === 'expand-ghost-desks') return (await import('./verify-office/expand-ghost-desks.mjs')).verifyExpansion(process.argv.slice(3));
  if (process.argv[2] === 'skill-hand') return (await import('./verify-office/skill-hand.mjs')).verifySkillHand(process.argv.slice(3));
  if (process.argv[2] === 'lobby-layout') return (await import('./verify-office/lobby-layout.mjs')).verifyLobby(process.argv.slice(3));
  if (process.argv[2] === 'showcase-wall') return (await import('./verify-office/showcase-wall.mjs')).verifyShowcaseWall(process.argv.slice(3));
  const o = parse(process.argv.slice(2));
  if (o.command === 'places') {
    for (const [name, p] of Object.entries(PLACES)) console.log(`${name}\n  在哪：${p.what}\n  看到：${p.expect}`);
    return;
  }
  if (o.command === 'start') {
    const e = await startInstance({ mode: o.mode, workers: o.workers, projects: o.projects, screen: o.screen, features: featuresOf(o), robot: o.robot, titles: o.titles, waitingFirst: o.waitingFirst, ...filmsOf(o) });

    console.log(`已启动 ${e.base}（pid ${e.pid}，${e.mode} 模式），用完运行：npm run verify -- stop --port ${e.port}`);
    return;
  }
  if (o.command === 'stop') {
    const ports = o.all ? entries().map((e) => e.port) : [o.port ?? entries()[0]?.port].filter(Boolean);
    if (!ports.length) return console.log('没有登记的实例');
    for (const p of ports) console.log(JSON.stringify(await stopInstance(p)));
    return;
  }
  if (o.command === 'main-pane') {
    const port = o.port ?? entries()[0]?.port;
    const entry = port && readEntry(port);
    if (!entry) throw new Error('没有登记的实例：先 npm run verify -- start');
    setMainPane(entry, o.status);
    console.log(`端口 ${port} 的模拟主对话窗格现在是 ${o.status}`);
    return;
  }
  if (o.command === 'close-pane') {
    const port = o.port ?? entries()[0]?.port;
    const entry = port && readEntry(port);
    if (!entry) throw new Error('没有登记的实例：先 npm run verify -- start');
    closePane(entry, o.status);
    console.log(`端口 ${port} 的模拟窗格 ${o.status} 关掉了，下一次轮询 herdr 就不再列出它`);
    return;
  }
  if (o.command === 'grill') {
    const port = o.port ?? entries()[0]?.port;
    const entry = port && readEntry(port);
    if (!entry) throw new Error('没有登记的实例：先 npm run verify -- start');
    console.log(`端口 ${port}：${grillCommand(entry, o.status, o.words)}`);
    return;
  }
  if (o.command === 'merge') {
    const port = o.port ?? entries()[0]?.port;
    const entry = port && readEntry(port);
    if (!entry) throw new Error('没有登记的实例：先 npm run verify -- start');
    mergePr(entry, o.status);
    console.log(`端口 ${port} 的模拟 gh 现在说 PR #${String(o.status).split(':')[0]} 合并了，2 秒内办公室庆祝`);
    return;
  }
  if (o.command === 'doctor') {
    const port = o.port ?? entries()[0]?.port;
    if (!port) throw new Error('没有登记的实例：先 npm run verify -- start');
    const r = await doctor(port);
    process.exitCode = r.ok ? 0 : 1;
    return;
  }

  if (o.command === 'castle-decide') {
    if (o.port || o.mode !== 'herdr' || o.client !== 'chromium') throw new Error('castle-decide 只运行自己新建的 Chromium 验证实例');
    const { checkCastleDecisions } = await import('./verify-office/castle-decide.mjs');
    await checkCastleDecisions({ out: o.out ?? path.join(os.tmpdir(), 'verify-office-evidence', 'castle-' + stamp()), language: o.language });
    return;
  }

  // run
  if (!o.steps.length) o.steps.push({ at: '大厅', press: [], click: [], wait: 1.5, menu: false });
  const out = o.out ?? path.join(os.tmpdir(), 'verify-office-evidence', stamp());
  mkdirSync(out, { recursive: true });
  const lines = [];
  const log = (line) => { lines.push(line); console.log(line); };
  const errors = [];
  const manifest = { startedAt: new Date().toISOString(), command: `npm run verify -- ${process.argv.slice(2).join(' ')}`, out, client: o.client, mode: o.mode, data: o.mode === 'herdr' ? `模拟 herdr：${o.workers} 个员工、${o.projects} 个项目楼层、一个主对话窗格，每个窗格 ${o.screen.join('x')}，不读真实 herdr` : '访客模式自带的演示数据', positioning: DEBUG_NOTE, steps: [], errors };
  let entry, ownInstance = false, client;
  try {
    if (o.port) {
      entry = readEntry(o.port);
      if (!entry) throw new Error(`端口 ${o.port} 不是登记过的验证实例；只驱动 npm run verify -- start 起的实例`);
      o.mode = entry.mode;
    } else {
      if (o.client === 'desktop') desktopAllowed(o.anyway);
      entry = await startInstance({ mode: o.mode, workers: o.workers, projects: o.projects, screen: o.screen, features: featuresOf(o), robot: o.robot, titles: o.titles, waitingFirst: o.waitingFirst, ...filmsOf(o) });

      ownInstance = true;
    }
    manifest.instance = { base: entry.base, pid: entry.pid, mode: entry.mode, features: entry.features, ...(entry.dispatchEvents ? { dispatchEvents: entry.dispatchEvents, dispatchTargets: entry.dispatchTargets } : {}) };
    log(`实例 ${entry.base}（pid ${entry.pid}，${entry.mode} 模式）`);
    const check = await doctorInstance(entry.port);
    for (const c of check.checks) log(`自检 ${c.ok ? '通过' : '不通过'}：${c.name}：${c.detail}`);
    if (!check.ok) throw new Error('自检没通过，不驱动这个实例');
    client = await openClient({ client: o.client, base: entry.base, query: o.query, language: o.language, mode: entry.mode, size: o.size, anyway: o.anyway, log });
    watchErrors(client.page, errors);
    if (o.command === 'owl-terminal') {
      if (o.mode !== 'herdr' || o.port) throw new Error('owl-terminal 只在新起的模拟 herdr 实例验证输入');
      manifest.terminalEvents = [];
      watchOwlTerminal(client.page, manifest.terminalEvents);
      await client.page.reload();
    }
    await enter(client.page, entry.mode, log);
    manifest.webgl = await client.page.evaluate(() => {
      const gl = window.__office.renderer.getContext();
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return {
        renderer: gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
        vendor: gl.getParameter(ext ? ext.UNMASKED_VENDOR_WEBGL : gl.VENDOR),
        version: gl.getParameter(gl.VERSION),
        viewport: [innerWidth, innerHeight],
        devicePixelRatio,
      };
    });
    log(`WebGL renderer：${manifest.webgl.renderer}`);
    if (o.command === 'owl-terminal') {
      manifest.steps = await checkOwlTerminals(client.page, out, manifest.terminalEvents, log, manifest.steps);
      manifest.terminalInput = '真实浏览器键盘 → 办公室 WebSocket → 模拟 herdr 输入记录 → 实时回显；不连接真实 herdr';
    }
    if (o.command === 'dispatch-judgement') {
      const { checkDispatchJudgements } = await import('./verify-office/dispatch-judgement.mjs');
      manifest.dispatchJudgement = await checkDispatchJudgements(client.page, entry, out, log, manifest.steps);
    }
    for (const [i, s] of (['owl-terminal', 'dispatch-judgement'].includes(o.command) ? [] : o.steps).entries()) {
      try {
        manifest.steps.push(await runStep(client.page, s, out, i + 1, log));
      } catch (e) {
        const file = path.join(out, `${String(i + 1).padStart(2, '0')}-失败.png`);
        await client.page.screenshot({ path: file }).catch(() => {});
        manifest.steps.push({ step: i + 1, at: s.at, failed: e.message, shots: [file] });
        log(`第 ${i + 1} 步失败：${e.message}（失败时的画面：${file}）`);
        process.exitCode = 1;
      }
    }
    if (errors.length) { log(`页面错误 ${errors.length} 条：${errors.slice(0, 3).join(' | ')}`); process.exitCode = 1; }
  } catch (e) {
    log(`出错：${e.message}`);
    manifest.failure = e.message;
    if (client) await client.page.screenshot({ path: path.join(out, '失败.png') }).catch(() => {});
    process.exitCode = 1;
  } finally {
    await client?.close().catch(() => {});
    if (entry && ownInstance) {
      writeFileSync(path.join(out, '服务端.log'), readFileSync(entry.log));
      const actions = path.join(entry.home, 'terminal-actions.jsonl');
      if (existsSync(actions)) writeFileSync(path.join(out, '终端输入.jsonl'), readFileSync(actions));
    }
    if (entry && ownInstance && !o.keep) {
      const stopped = await stopInstance(entry.port);
      manifest.cleanup = { ...stopped, listenerAfter: listener(entry.port) ?? null };
      log(`清理：进程${stopped.processGone ? '已退出' : '还在'}，端口 ${entry.port} ${stopped.portFree ? '已空' : '还被占着'}，临时目录${stopped.homeRemoved ? '已删' : '还在'}`);
    } else if (entry && ownInstance) log(`实例留着（--keep）：npm run verify -- stop --port ${entry.port}`);
    manifest.finishedAt = new Date().toISOString();
    manifest.elapsedSeconds = (performance.now() - started) / 1000;
    manifest.log = lines;
    writeFileSync(path.join(out, '清单.json'), JSON.stringify(manifest, null, 2));
    console.log(`证据：${out}（${existsSync(out) ? '在' : '不在'}）`);
  }
}

main().catch((e) => { console.error(e.message); process.exitCode = 1; });

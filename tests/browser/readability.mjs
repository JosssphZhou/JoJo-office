// How readable the office is, measured on the page (docs/界面设计.md, 「可读性」): the size the glyphs come out at,
// the contrast against the pixels behind them in a real screenshot, boxes of text that overlap each other or a
// worker's face, text cut short with no way to read the rest, too many words, and canvas text drawn at fewer
// pixels than the screen shows. DOM text and the text drawn in the 3D scene (name tags, task cards, signs) alike.
// It runs against a herdr office with simulated employees (tests/browser/fake-herdr-office.ts), at three window
// sizes on a 2x screen, writes a screenshot of each place it measured and readability.json, prints a summary and
// exits 1 when anything fails.
//   node tests/browser/readability.mjs http://127.0.0.1:4732 <folder> [hud,overview,first,menu,card,settings,elevator] [--floor <name-or-id>]
import { signInFixture } from './review-auth.mjs';
import { chromium } from 'playwright-core';
import { mkdir, writeFile } from 'node:fs/promises';

const args = process.argv.slice(2);
const [base, out] = args;
const floorAt = args.indexOf('--floor');
const floorArg = floorAt < 0 ? '大厅' : args[floorAt + 1];
if (!floorArg || floorArg.startsWith('--')) throw new Error('--floor needs a name or id');
const onlyArg = args[2]?.startsWith('--') ? undefined : args[2];
if (!base || !out || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Give a local fake herdr office and a folder');
await mkdir(out, { recursive: true });
const VIEWPORTS = (process.env.READABILITY_VIEWPORTS ?? '1440x900,1920x1080,1100x800').split(',').map((v) => { const [width, height] = v.split('x').map(Number); return { width, height }; });
const PLACES = ['hud', 'overview', 'first', 'menu', 'card', 'settings', 'elevator'];
const only = onlyArg ? onlyArg.split(',') : PLACES;

/** The lines: glyph height is about 0.94 of the CSS size for Chinese (PingFang, the rounded face). */
export const RULES = {
  glyph: 0.94,
  glance: 18, // a name, a task card's title, the waiting banner, a key number
  body: 15, // text to read
  chinese: 13, // the smallest Chinese, for times and secondary labels
  latin: 12, // digits and Latin that nobody needs at a glance
  contrast: 4.5,
  contrastLarge: 3, // 24px regular, 19px bold and up
  nameUnits: 6, // a name tag, in Chinese characters (Latin counts half)
  cardLineUnits: 12,
  bannerLines: 2,
  hintUnits: 13, // the hint bar besides its key caps: about 12 Chinese characters
};

/** Runs in the page: every piece of visible text and what is known about it. */
function collect(rules) {
  const o = window.__office;
  const W = innerWidth, H = innerHeight;
  const CJK = /[㐀-鿿豈-﫿]/;
  const units = (t) => [...t].reduce((n, c) => n + (CJK.test(c) ? 1 : /\s/.test(c) ? 0.3 : 0.5), 0);
  const modal = [...document.querySelectorAll('.ui-backdrop, .backdrop')].find((b) => b.getBoundingClientRect().width > 0 && !b.classList.contains('menu-backdrop') && !b.classList.contains('clear'));
  const scope = modal ?? document.body;
  const SKIP = '.live-view, .live-host, .xterm, .staff-term, canvas, svg, #loading, .emote-pop, [aria-hidden="true"], .hidden, .hud-off';
  const GLANCE = '.needs-you-text strong, .needs-you-action, .project-name, .dock-btn';
  const BODY = '#hint, .ui-toast, .menu-item, .ui-row, .floor-name, .ui-body p, .md p, .staff-lines, .side .name';
  /** Small on purpose: key caps, tags, a time beside a name. */
  const SMALL = '.ui-kbd, .key, .mi-key, .ui-tag, .here-tag, small, .meta, .sub, .floor-stats, .needs-you-time';
  // The solid panels over the scene: text or a label under one of them (not inside it) can't be seen, so it isn't measured.
  const PANELS = '.hud-menu, .floor-menu, .side section.panel, .needs-you, .project, .dock-btn, #hint, .ui-toast, .chat input';
  const panels = [...document.querySelectorAll(PANELS)].filter((p) => p.getBoundingClientRect().width > 0 && getComputedStyle(p).visibility === 'visible' && !p.closest('.hidden, .hud-off'));
  const covered = (box, el) => {
    const x = (box.left + box.right) / 2, y = (box.top + box.bottom) / 2;
    return panels.some((p) => { if (el && p.contains(el)) return false; const r = p.getBoundingClientRect(); return x > r.left && x < r.right && y > r.top && y < r.bottom; });
  };
  /** Scrolled out of its box (the rest of a long window): not on screen, so not measured. */
  const clipped = (el, box) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const o = getComputedStyle(p).overflowY;
      if (o !== 'auto' && o !== 'scroll' && o !== 'hidden') continue;
      const r = p.getBoundingClientRect();
      if (box.bottom > r.bottom + 1 || box.top < r.top - 1) return true;
    }
    return false;
  };
  const opacity = (el) => { let a = 1; for (let e = el; e && e !== document.documentElement; e = e.parentElement) a *= Number(getComputedStyle(e).opacity); return a; };
  const texts = [];
  for (const el of scope.querySelectorAll('*')) {
    if (el.closest(SKIP)) continue;
    const own = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim());
    if (!own.length) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility !== 'visible' || opacity(el) < 0.5) continue;
    const range = document.createRange();
    const rects = own.flatMap((n) => { range.selectNodeContents(n); return [...range.getClientRects()]; }).filter((r) => r.width > 1 && r.height > 1);
    if (!rects.length) continue;
    const box = { left: Math.min(...rects.map((r) => r.left)), top: Math.min(...rects.map((r) => r.top)), right: Math.max(...rects.map((r) => r.right)), bottom: Math.max(...rects.map((r) => r.bottom)) };
    // Text cut off by its own box (an ellipsis) only shows inside that box.
    if (getComputedStyle(el).overflow !== 'visible') { const r = el.getBoundingClientRect(); box.left = Math.max(box.left, r.left); box.right = Math.min(box.right, r.right); box.top = Math.max(box.top, r.top); box.bottom = Math.min(box.bottom, r.bottom); }
    if (box.right < 0 || box.bottom < 0 || box.left > W || box.top > H) continue;
    if (covered(box, el) || clipped(el, box)) continue;
    const text = own.map((n) => n.textContent).join('').trim();
    const er = el.getBoundingClientRect();
    const scale = el.offsetHeight > 0 && er.height > 0 ? er.height / el.offsetHeight : 1;
    const px = parseFloat(cs.fontSize) * scale;
    const weight = Number(cs.fontWeight) || 400;
    const truncated = (cs.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1) || (cs.webkitLineClamp !== 'none' && el.scrollHeight > el.clientHeight + 1);
    const hoverText = [el.title, el.getAttribute('aria-label'), el.closest('[title]')?.getAttribute('title'), el.closest('[aria-label]')?.getAttribute('aria-label')].filter(Boolean).join(' ');
    const lineTops = new Set(rects.map((r) => Math.round(r.top / 4)));
    texts.push({
      kind: 'dom', text: text.slice(0, 80), box, px, weight, cjk: CJK.test(text), color: cs.color,
      role: el.closest(SMALL) ? 'small' : el.matches(GLANCE) || el.closest(GLANCE) ? 'glance' : el.matches(BODY) || el.closest(BODY) ? 'body' : 'small',
      truncated, hover: truncated && hoverText.includes(text.replace(/…$/, '').slice(0, 6)), lines: lineTops.size,
      panel: !!el.closest(PANELS),
      where: el.closest('.needs-you') ? 'banner' : el.closest('#hint') ? 'hint' : el.className && typeof el.className === 'string' ? el.className.split(' ')[0] : el.tagName.toLowerCase(),
    });
  }
  // The hint bar as a whole: its words without the key caps.
  const hint = document.querySelector('#hint');
  const hintWords = hint && !hint.classList.contains('hidden') && hint.getBoundingClientRect().width > 0 ? [...hint.childNodes].map((n) => (n.nodeType === 1 && n.classList.contains('key') ? '' : n.textContent)).join(' ').replace(/\s+/g, ' ').trim() : '';
  // The banner's lines.
  const banner = document.querySelector('.needs-you:not(.hidden) .needs-you-text');
  const bannerLines = banner ? new Set([...banner.querySelectorAll('*')].flatMap((e) => [...e.getClientRects()]).map((r) => Math.round(r.top / 6))).size : 0;

  // Text drawn in the scene: every visible sprite or plane with a canvas and words, projected to the screen.
  const labels = [];
  const heads = [];
  if (!modal && o) {
    const cam = o.camera;
    cam.updateMatrixWorld();
    o.scene.updateMatrixWorld(true);
    const inScene = (obj) => { for (let p = obj; p; p = p.parent) { if (!p.visible) return false; if (p === o.scene) return true; } return false; };
    const project = (obj, w, h, center) => {
      const pos = obj.getWorldPosition(obj.position.clone());
      const view = pos.clone().applyMatrix4(cam.matrixWorldInverse);
      const depth = -view.z;
      if (depth <= 0.05) return null;
      const ndc = pos.clone().project(cam);
      if (Math.abs(ndc.x) > 1.05 || Math.abs(ndc.y) > 1.05) return null;
      const sc = obj.getWorldScale(obj.scale.clone());
      const sw = (sc.x * w) * cam.projectionMatrix.elements[0] / depth * W / 2;
      const sh = (sc.y * h) * cam.projectionMatrix.elements[5] / depth * H / 2;
      const x = (ndc.x + 1) * W / 2, y = (1 - ndc.y) * H / 2;
      return { left: x - sw * center.x, top: y - sh * (1 - center.y), right: x + sw * (1 - center.x), bottom: y + sh * center.y, depth };
    };
    o.scene.traverse((obj) => {
      const map = obj.material?.map;
      const canvas = map?.image;
      const words = obj.userData?.text ?? (obj.userData?.lines ? obj.userData.lines.join(' ') : undefined);
      if (!(canvas instanceof HTMLCanvasElement) || words === undefined || !inScene(obj)) return;
      const isSprite = obj.isSprite === true;
      const box = isSprite ? project(obj, 1, 1, obj.center) : (() => { const g = obj.geometry?.parameters; return g ? project(obj, g.width, g.height, { x: 0.5, y: 0.5 }) : null; })();
      if (!box) return;
      const height = box.bottom - box.top;
      // The words' size: a name tag's text is its height over PILL_HEIGHT (1.6); a card's smallest and biggest are its text shares.
      const share = obj.userData.textShare;
      const kind = (obj.name === 'worker-name' || obj.name === 'attached-name') ? 'name' : share ? 'card' : isSprite ? 'bubble' : 'sign';
      const textPx = share ? { min: height * share.min, max: height * share.max } : { min: height / 1.6, max: height / 1.6 };
      labels.push({ kind, text: String(words).slice(0, 80), lines: obj.userData.lines ?? [String(words)], box, px: textPx, ratio: canvas.width / Math.max(1, box.right - box.left), cut: /…/.test(String(words)), canvas: { w: canvas.width, h: canvas.height }, id: obj.uuid });
    });
    for (const [, v] of o.workerViews) {
      const p = v.model.root.getWorldPosition(v.model.root.position.clone());
      p.y += 0.85;
      const ndc = p.clone().project(cam);
      const head = { x: (ndc.x + 1) * W / 2, y: (1 - ndc.y) * H / 2 };
      // A face behind a solid menu is not visible. Keep checking faces exposed in the scene,
      // as we already do for text covered by these same panels.
      if (Math.abs(ndc.x) <= 1 && Math.abs(ndc.y) <= 1 && ndc.z < 1 && !covered({ left: head.x, right: head.x, top: head.y, bottom: head.y })) heads.push(head);
    }
  }
  const gl = o?.renderer?.getContext();
  const debug = gl?.getExtension('WEBGL_debug_renderer_info');
  const gpu = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl?.getParameter(gl.RENDERER);
  return { W, H, gpu, location: o && { floor: o.store.floor, feet: o.player.pos.toArray(), camera: o.camera.position.toArray() }, panels: panels.map(p => { const r = p.getBoundingClientRect(); return {left:r.left,top:r.top,right:r.right,bottom:r.bottom}; }), dpr: devicePixelRatio, pixelRatio: o?.renderer?.getPixelRatio?.() ?? null, modal: !!modal, texts, labels, heads, hintWords, hintUnits: units(hintWords), bannerLines };
}

/** Runs in the page: the label canvases' two main colors, for their contrast. */
function labelColors(ids) {
  const out = {};
  window.__office.scene.traverse((obj) => {
    if (!ids.includes(obj.uuid)) return;
    const c = obj.material.map.image;
    const g = c.getContext('2d', { willReadFrequently: true });
    const d = g.getImageData(0, 0, c.width, c.height).data;
    const hist = new Map();
    for (let i = 0; i < d.length; i += 4 * 3) {
      if (d[i + 3] < 250) continue;
      const k = `${d[i] >> 3},${d[i + 1] >> 3},${d[i + 2] >> 3}`;
      hist.set(k, (hist.get(k) ?? 0) + 1);
    }
    out[obj.uuid] = [...hist.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, n]) => [k.split(',').map((v) => Number(v) * 8 + 4), n]);
  });
  return out;
}

/** Runs in the page: for each box, the patches of color behind its text in the screenshot. */
async function boxColors({ png, boxes, dpr }) {
  const img = new Image();
  img.src = `data:image/png;base64,${png}`;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  return boxes.map((b) => {
    const x = Math.max(0, Math.floor(b.left * dpr)), y = Math.max(0, Math.floor(b.top * dpr));
    const w = Math.min(c.width - x, Math.ceil((b.right - b.left) * dpr)), h = Math.min(c.height - y, Math.ceil((b.bottom - b.top) * dpr));
    if (w < 2 || h < 2) return [];
    const d = g.getImageData(x, y, w, h).data;
    const hist = new Map();
    for (let i = 0; i < d.length; i += 4) {
      const k = `${d[i] >> 3},${d[i + 1] >> 3},${d[i + 2] >> 3}`;
      hist.set(k, (hist.get(k) ?? 0) + 1);
    }
    const total = w * h;
    return [...hist.entries()].filter(([, n]) => n / total >= 0.04).map(([k, n]) => [k.split(',').map((v) => Number(v) * 8 + 4), n / total]);
  });
}

const lum = ([r, g, b]) => [r, g, b].map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const rgb = (css) => css.match(/[\d.]+/g).slice(0, 3).map(Number);
const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 60;
const overlap = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2;
const inset = (b, f) => { const dx = (b.right - b.left) * f, dy = (b.bottom - b.top) * f; return { left: b.left + dx, right: b.right - dx, top: b.top + dy, bottom: b.bottom - dy }; };

// Studio measurements use the hardware renderer, matching npm run verify.
const gpuArgs = process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : [];
const browser = await chromium.launch({ headless: true, channel: 'chromium', args: [...gpuArgs, '--force-device-scale-factor=2', '--window-size=1440,987'] });
const report = [];
try {
  for (const vp of VIEWPORTS) {
    const context = await browser.newContext({ locale: 'zh-CN', viewport: null });
    await signInFixture(context, base);
    await context.addInitScript(() => {
      localStorage.setItem('agent-office.profile', JSON.stringify({ name: '验收', color: '#4f86f7', look: { skin: 2, hair: 1, style: 0 } }));
      localStorage.setItem('agent-office.settings', JSON.stringify({ muted: true, notify: false, view: 'third' }));
    });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    const { windowId } = await cdp.send('Browser.getWindowForTarget');
    await cdp.send('Browser.setWindowBounds', { windowId, bounds: { width: vp.width, height: vp.height + 87 } });
    await page.waitForFunction(v => innerWidth === v.width && innerHeight === v.height && devicePixelRatio === 2, vp);
    page.setDefaultTimeout(90000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const toFloor = async () => {
      await page.waitForFunction(() => window.__office?.net.up && !document.querySelector('#loading') && window.__office.store.floors.length > 0).catch(async e => {
        await page.screenshot({path:`${out}/load-failure-${vp.width}.png`}).catch(()=>{});
        console.error({errors,state:await page.evaluate(()=>({text:document.body.innerText,ready:!!window.__office,net:window.__office?.net.up})).catch(()=>null)});
        throw e;
      });
      const target = await page.evaluate((name) => {
        const o = window.__office;
        if (name === '天台' || name === '@roof' || name === 'roof') return '@roof';
        if (name === '车库' || name === '@garage' || name === 'garage') return '@garage';
        if (name === '访客模式' || name === 'visitor') { if (!window.__OFFICE_VISITOR__) throw new Error('访客模式 needs a visitor server'); return o.store.floors.find(f => f.name === '大厅' || f.id === 'herdr-all')?.id; }
        if (name === '阁楼' || name === 'loft') return o.store.floors.find(f => f.name === '3D 办公室')?.id ?? o.store.floor;
        const f = o.store.floors.find(x => x.id === name || x.name === name || (name === '大厅' && x.id === 'lobby'));
        if (!f) throw new Error(`Unknown floor ${name}; available: ${o.store.floors.map(x => `${x.name} (${x.id})`).join(', ')}`);
        return f.id;
      }, floorArg);
      await page.evaluate((id) => { const o = window.__office; if (id === '@roof' || id === '@garage') o.ride(id); else if (o.store.floor !== id) o.switchFloor(id); }, target);
      await page.waitForFunction((id) => { const o = window.__office; return id === '@garage' ? o.player.pos.y < -2 : o.store.floor === id; }, target);
      if (target !== '@garage' && target !== '@roof') await page.waitForFunction(() => {
        const o = window.__office, floor = o.store.currentFloor();
        return o.arrivals.walkers.length === 0 && o.workerViews.size >= (floor?.workers ?? 0);
      });
      console.log(`floor: ${floorArg} (${target}), ${await page.evaluate(() => window.__office.workerViews.size)} workers`);
      await page.waitForTimeout(2500);
    };
    const stand = (first) => page.evaluate((first) => {
      const o = window.__office, p = o.player;
      if (first === 'loft' || first === 'loft-first') { p.setView?.(first === 'loft-first' ? 'first' : 'third'); p.stand(); p.pos.set(10.5, 3, 9); p.camYaw = 0; p.camPitch = 0.25; p.lookPitch = -0.1; p.camDist = 5; p.updateCamera(true); return; }
      // Arriving by elevator proves the region; move the fixture out of its cabin to measure
      // the bar/bartender and parked cars rather than an empty shaft wall and the player's head.
      if (o.store.floor === '@roof' || p.pos.y < -2) {
        const roof = o.store.floor === '@roof';
        p.stand(); p.setView?.(first ? 'first' : 'third');
        p.pos.set(roof ? 10 : -8, roof ? 0 : p.street, roof ? -1 : -8);
        p.camYaw = roof ? -Math.PI/2 : 0; p.camPitch = 0.15; p.lookPitch = -0.08; p.camDist = 4; p.updateCamera(true); return;
      }
      const v = [...o.workerViews.values()][first ? 1 : 0] ?? [...o.workerViews.values()][0];
      if (!v || o.store.floor === '@roof' || p.pos.y < -2) { p.setView?.(first ? 'first' : 'third'); return; }
      const at = v.model.root.getWorldPosition(p.pos.clone());
      if (first) { p.setView?.('first'); p.pos.set(at.x, 0, at.z + 1.6); p.camYaw = 0; p.lookPitch = -0.15; return; }
      p.setView?.('third'); p.stand(); p.pos.set(at.x, 0, at.z + 3); p.camYaw = 0; p.camPitch = 0.25; p.camDist = 5; p.updateCamera(true);
    }, first);
    const measure = async (place) => {
      await page.waitForTimeout(900);
      // Keep measurement and pixels on the same DOM animation frame. Fast-forwarding a finite
      // merge banner during capture removes it after its text was measured.
      await page.evaluate(() => { window.__readabilityAnimations = document.getAnimations().filter(a => a.playState === 'running'); for (const a of window.__readabilityAnimations) a.pause(); });
      // Live visitor counts can change between reading DOM text and capturing pixels. Retry that
      // frame rather than comparing a former count/color with a new row. Standards stay unchanged.
      let data, png, stable = false;
      const signature = d => JSON.stringify(d.texts.map(t => [t.text, t.color, t.box]));
      for (let attempt = 0; attempt < 5; attempt++) {
        data = await page.evaluate(collect, RULES);
        png = (await page.screenshot({ path: `${out}/${place}-${vp.width}.png`, animations: 'allow' })).toString('base64');
        if (signature(data) === signature(await page.evaluate(collect, RULES))) { stable = true; break; }
      }
      if (!stable) throw new Error(`DOM changed throughout capture: ${floorArg} ${place} ${vp.width}`);
      if (['车库','@garage','garage'].includes(floorArg) && !(data.location.feet[1] < -2)) throw Error('Garage camera returned upstairs');
      if (['阁楼','loft'].includes(floorArg) && !(data.location.feet[1] >= 2.5)) throw Error('Loft camera returned downstairs');
      if (['天台','@roof','roof'].includes(floorArg) && data.location.floor !== '@roof') throw Error('Roof camera left the roof');
      const patches = await page.evaluate(boxColors, { png, boxes: data.texts.map((t) => t.box), dpr: data.dpr });
      const labelHist = data.labels.length ? await page.evaluate(labelColors, data.labels.map((l) => l.id)) : {};
      const fails = [];
      const fail = (rule, what) => fails.push({ rule, ...what });
      for (const [i, t] of data.texts.entries()) {
        const glyph = t.px * RULES.glyph;
        const need = t.role === 'glance' ? RULES.glance : t.role === 'body' ? RULES.body : t.cjk ? RULES.chinese : RULES.latin;
        if ((t.cjk || t.role !== 'small' ? glyph : t.px) < need - 0.05) fail('size', { text: t.text, where: t.where, got: +glyph.toFixed(1), need });
        const fg = rgb(t.color);
        const bgs = patches[i].map(([c]) => c).filter((c) => !near(c, fg));
        if (bgs.length) {
          const worst = Math.min(...bgs.map((c) => contrast(fg, c)));
          const large = t.px >= 24 || (t.weight >= 600 && t.px >= 19);
          const want = large ? RULES.contrastLarge : RULES.contrast;
          if (worst < want) fail('contrast', { text: t.text, where: t.where, got: +worst.toFixed(2), need: want });
        }
        if (t.truncated && !t.hover) fail('cut', { text: t.text, where: t.where });
      }
      for (const l of data.labels) {
        const smallest = l.px.min * RULES.glyph, biggest = l.px.max * RULES.glyph;
        if (l.kind === 'name' && smallest < RULES.glance - 0.05) fail('size', { text: l.text, where: 'name tag', got: +smallest.toFixed(1), need: RULES.glance });
        if (l.kind === 'card' && biggest < RULES.glance - 0.05) fail('size', { text: l.text, where: 'task card title', got: +biggest.toFixed(1), need: RULES.glance });
        if (l.kind === 'card' && smallest < RULES.chinese - 0.05) fail('size', { text: l.text, where: 'task card', got: +smallest.toFixed(1), need: RULES.chinese });
        // A name tag may be cut: the task card that opens when the pointer is on the worker has the whole title.
        if (l.cut && l.kind !== 'name') fail('cut', { text: l.text, where: l.kind });
        if (l.kind === 'name') { const u = [...l.text].reduce((n, c) => n + (/[㐀-鿿]/.test(c) ? 1 : 0.5), 0); if (u > RULES.nameUnits) fail('words', { text: l.text, where: 'name tag', got: u, need: RULES.nameUnits }); }
        if (l.kind === 'card') for (const line of l.lines) { const u = [...line].reduce((n, c) => n + (/[㐀-鿿]/.test(c) ? 1 : 0.5), 0); if (u > RULES.cardLineUnits) fail('words', { text: line, where: 'task card line', got: u, need: RULES.cardLineUnits }); }
        if (l.ratio < data.dpr * 0.9) fail('sharp', { text: l.text, where: l.kind, got: +l.ratio.toFixed(2), need: data.dpr });
        const hist = labelHist[l.id] ?? [];
        if (hist.length >= 2) {
          const [fill] = hist[0];
          const ink = hist.slice(1).map(([c]) => c).sort((a, b) => contrast(fill, b) - contrast(fill, a))[0];
          const c = contrast(fill, ink);
          if (c < RULES.contrast) fail('contrast', { text: l.text, where: l.kind, got: +c.toFixed(2), need: RULES.contrast });
        }
      }
      // Staff labels must remain wholly in view and outside opaque HUD panels, including their borders.
      for (const l of data.labels.filter(l => l.kind === 'name' || l.kind === 'card')) {
        if (l.box.left < 8 - 0.01 || l.box.top < 8 - 0.01 || l.box.right > data.W - 8 + 0.01 || l.box.bottom > data.H - 8 + 0.01) fail('screen', { text: l.text, where: l.kind });
        if(data.panels.some(p => overlap(l.box,p))) fail('hud', {text:l.text,where:l.kind});
      }
      // Boxes of text that cover each other, or a worker's face.
      const boxes = [...data.texts.map((t) => ({ text: t.text, where: t.where, box: t.box, panel: t.panel })), ...data.labels.map((l) => ({ text: l.text, where: l.kind, box: inset(l.box, l.kind === 'card' ? 0.08 : 0.12), scene: true }))];
      const fixture = (x) => x.where === 'sign';
      for (let a = 0; a < boxes.length; a++) for (let b = a + 1; b < boxes.length; b++) if (!(fixture(boxes[a]) || fixture(boxes[b])) && overlap(boxes[a].box, boxes[b].box)) fail('overlap', { text: `${boxes[a].text} / ${boxes[b].text}`, where: `${boxes[a].where} / ${boxes[b].where}` });
      for (const head of data.heads) for (const b of boxes) if (!fixture(b) && head.x > b.box.left && head.x < b.box.right && head.y > b.box.top && head.y < b.box.bottom) fail('face', { text: b.text, where: b.where });
      if (data.hintUnits > RULES.hintUnits) fail('words', { text: data.hintWords, where: 'hint bar', got: +data.hintUnits.toFixed(1), need: RULES.hintUnits });
      if (data.bannerLines > RULES.bannerLines) fail('words', { text: 'banner', where: 'banner', got: data.bannerLines, need: RULES.bannerLines });
      if (data.pixelRatio !== null && data.pixelRatio < data.dpr * 0.9 && data.labels.length) fail('sharp', { text: '3D scene', where: 'renderer pixel ratio', got: data.pixelRatio, need: data.dpr });
      report.push({ floor: floorArg, gpu: data.gpu, dpr: data.dpr, pixelRatio: data.pixelRatio, location: data.location, viewport: `${vp.width}x${vp.height}`, place, texts: data.texts.map((t) => t.text), labels: data.labels.map((l) => `${l.kind}:${l.text}`), fails });
      await page.evaluate(() => { for (const a of window.__readabilityAnimations ?? []) a.play(); delete window.__readabilityAnimations; });
      console.log(`renderer: ${data.gpu}`);
      console.log(`${vp.width}x${vp.height} ${place.padEnd(9)} ${data.texts.length} texts ${data.labels.length} labels: ${fails.length ? `${fails.length} failing` : 'pass'}`);
    };
    await page.goto(`${base}/`);
    await toFloor();
    if (only.includes('hud')) { await stand(floorArg === '阁楼' || floorArg === 'loft' ? 'loft' : false); await measure('hud'); }
    if (only.includes('first')) { await stand(floorArg === '阁楼' || floorArg === 'loft' ? 'loft-first' : true); await page.waitForTimeout(800); await measure('first'); await stand(false); }
    if (only.includes('flash')) {
      // Capture the real waiting flash at its brightest phase, without changing styles or thresholds.
      await stand(false);
      await page.evaluate(() => { const el=document.querySelector('.needs-you-flash'); el.classList.remove('on'); void el.offsetWidth; el.classList.add('on'); const a=el.getAnimations()[0]; a.pause(); a.currentTime=288; });
      await measure('flash');
    }
    if (only.includes('celebrate')) {
      // Fixture event enters the real celebration feature; the question and room card remain demo data.
      await page.locator('.needs-you:not(.hidden) .needs-you-ask').waitFor();
      await page.evaluate(() => window.__fireworks.merge('横幅可读性验收'));
      await page.locator('.mb-text').filter({ hasText: '横幅可读性验收' }).waitFor();
      await page.evaluate(() => { const a = document.querySelector('.mb-text')?.closest('.mb-train')?.getAnimations()[0]; if (!a) throw Error('Missing flight'); a.pause(); a.currentTime = Number(a.effect.getTiming().duration) * 0.5; });
      await measure('celebrate');
    }
    if (only.includes('stage')) {
      if (await page.evaluate(() => window.__office.store.floor) !== '@roof') throw Error('Stage acceptance requires --floor 天台');
      await page.evaluate(() => { const p=window.__office.player; p.stand(); p.setView('first'); p.pos.set(-3,0,-7); p.camYaw=0; p.lookPitch=-0.08; p.updateCamera(true); });
      await page.waitForFunction(() => document.querySelector('#hint')?.innerText.includes('混音师'));
      await measure('stage');
    }
    if (only.includes('menu')) { await page.keyboard.press('Tab'); await page.locator('.hud-menu').waitFor(); await measure('menu'); await page.keyboard.press('Escape'); }
    if (only.includes('card') && await page.evaluate(() => window.__office.store.currentFloor()?.workers > 0 && window.__office.player.pos.y >= -2 && window.__office.store.floor !== '@roof')) {
      const permitted = await page.evaluate(() => window.__office.store.me.visitor !== true || window.__office.store.peers.get(window.__office.store.you)?.visitor?.terminals === true);
      if (!permitted) {
        // The current main disallows guest staff cards. Record an unmet entrance, never a HUD pass.
        const data = await page.evaluate(collect, RULES);
        await page.screenshot({ path: `${out}/card-blocked-${vp.width}.png` });
        report.push({ floor: floorArg, gpu: data.gpu, dpr: data.dpr, pixelRatio: data.pixelRatio, location: data.location, viewport: `${vp.width}x${vp.height}`, place: 'card', texts: [], labels: [], fails: [{ rule: 'entry', text: '访客员工卡片未授权', where: 'staff card' }] });
        console.log(`${vp.width}x${vp.height} card: blocked by visitor permissions`);
      } else {
      await stand(false);
      // Seen across the table, a worker's laptop covers the middle of them and a click there opens the laptop's
      // terminal instead, so the click goes to the body first and then to the head.
      for (const dy of [0.7, 1.3, 1.0, 1.6]) {
        const p = await page.evaluate((dy) => { const o = window.__office; const v = [...o.workerViews.values()][0]; const at = v.model.root.getWorldPosition(o.player.pos.clone()); at.y += dy; o.camera.updateMatrixWorld(); at.project(o.camera); return { x: (at.x + 1) * innerWidth / 2, y: (1 - at.y) * innerHeight / 2 }; }, dy);
        await page.mouse.click(p.x, p.y);
        if (await page.locator('.staff-card').waitFor({ timeout: 2000 }).then(() => true, () => false)) break;
        // The laptop's terminal keeps Esc for the pane (⌘Esc closes it), so its ✕ closes it.
        await page.locator('.close:visible').first().click({ timeout: 1000 }).catch(() => {});
        await page.waitForTimeout(400);
      }
      await page.locator('.staff-card').waitFor();
      await measure('card');
      await page.keyboard.press('Escape');
      }
    }
    if (only.includes('settings')) { await page.keyboard.press('Tab'); await page.locator('.menu-item').filter({ hasText: /设置/ }).click(); await page.locator('.settings-tab').first().waitFor(); await measure('settings'); await page.keyboard.press('Escape'); }
    if (only.includes('elevator')) { await page.keyboard.press('Tab'); await page.locator('.menu-item').filter({ hasText: /电梯/ }).first().click(); await page.locator('.elevator').waitFor(); await measure('elevator'); await page.keyboard.press('Escape'); }
    if (only.includes('overview')) {
      const loft = floorArg === '阁楼' || floorArg === 'loft';
      const region = loft || ['天台', '@roof', 'roof', '车库', '@garage', 'garage'].includes(floorArg);
      // The office's ?overview pins the player upstairs every frame. These regions instead use
      // the real third-person camera at a high angle; otherwise garage/loft would measure the office.
      await page.goto(region ? `${base}/` : `${base}/?overview`); await toFloor();
      if (region) {
        await stand(loft ? 'loft' : false);
        await page.evaluate(() => { const p=window.__office.player; p.setView('third'); p.camPitch=0.65; p.camDist=5; p.updateCamera(true); });
      }
      await measure('overview');
    }
    await context.close();
  }
} finally {
  await browser.close();
}
await writeFile(`${out}/readability.json`, JSON.stringify(report, null, 2));
const all = report.flatMap((r) => r.fails.map((f) => ({ ...f, at: `${r.viewport} ${r.place}` })));
const byRule = {};
for (const f of all) (byRule[f.rule] ??= []).push(f);
for (const [rule, list] of Object.entries(byRule)) {
  console.log(`\n${rule}: ${list.length}`);
  const seen = new Set();
  for (const f of list) {
    const key = `${f.where}|${f.text}`;
    if (seen.has(key)) continue;
    seen.add(key);
    console.log(`  ${f.at.padEnd(20)} ${String(f.where).slice(0, 28).padEnd(28)} ${String(f.text).slice(0, 50)}${f.got !== undefined ? `  got ${f.got} need ${f.need}` : ''}`);
    if (seen.size >= 25) { console.log('  …'); break; }
  }
}
console.log(`Measured floor: ${floorArg}, ${VIEWPORTS.length} window sizes, ${report.length} places`);
console.log(all.length ? `\n${all.length} failing` : '\nall pass');
process.exitCode = all.length ? 1 : 0;

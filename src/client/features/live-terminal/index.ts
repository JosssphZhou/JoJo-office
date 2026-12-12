import * as THREE from 'three';
import type { Ctx } from '../../core/context';
import type { Parts } from '../../core/parts';
import { store } from '../../state';
import { mayReadTerminals } from '../visitor-rules/access';
import { tr } from '../../i18n';
import { h, modalOpen, openModal, toast } from '../../ui/dom';
import { registerTerminalOpener, type TerminalFind } from '../../ui/terminal-loader';
import type { openLiveTerminal } from './ui';
import type { LiveViewOptions } from './view';

/** Uses the office's terminal entrance, modal focus lifecycle and laptop painter. */
export function installLiveTerminal(ctx: Ctx, parts: Pick<Parts, 'views' | 'owl'>) {
  let view: ReturnType<typeof openLiveTerminal> | undefined;
  let loading: Promise<typeof import('./ui')> | undefined;
  let embedding: Promise<typeof import('./view')> | undefined;
  let loaded: typeof import('./view') | undefined;
  let cancelPending: (() => void) | undefined;
  const load = () => (loading ??= import('./ui').catch(e => { loading = undefined; throw e; }));
  // The messages go to the terminal once its module is in; before that nothing has been opened.
  const loadView = () => (embedding ??= import('./view').then(m => (loaded = m)).catch(e => { embedding = undefined; throw e; }));
  const open = (id: string, find?: TerminalFind) => {
    if (view?.id === id) { if (find) view.find(find); return; }
    cancelPending?.(); view?.close();
    let cancelled = false;
    const pending = openModal(h('div.modal', { role: 'dialog', 'aria-label': tr('Loading…') }, h('p', {}, tr('Loading…'))), { onClose: () => { cancelled = true; } });
    cancelPending = () => pending.close();
    void Promise.all([load(), loadView()]).then(([module]) => {
      if (cancelled) return;
      cancelPending = undefined;
      view = module.openLiveTerminal(ctx.net, id, () => { view = undefined; }, find, parts.owl?.worker(id));
      pending.close();
    }).catch(() => { if (!cancelled) { pending.close(); toast(tr('The terminal could not load. Please try again.'), 'warn'); } });
  };
  registerTerminalOpener((_, id, __, find) => {
    // A herdr employee's, or the owl's (features/owl: the main conversation, on no floor's list).
    if ((store.workers.get(id) ?? parts.owl?.worker(id))?.createdBy !== 'herdr') return false;
    open(id, find); return true;
  });
  ctx.messages.on('live.frame', msg => loaded?.liveViews.frame(msg));
  ctx.messages.on('live.imaged', msg => loaded?.liveViews.imaged(msg));
  ctx.messages.on('live.scrolled', msg => loaded?.liveViews.scrolled(msg));
  ctx.messages.on('live.closed', msg => loaded?.liveViews.closed(msg));
  ctx.messages.on('welcome', () => { lastWatch = ''; loaded?.liveViews.reconnect(); });
  ctx.net.onStatus(up => { if (!up) loaded?.liveViews.offline(); });
  store.on('floor', () => {
    cancelPending?.();
    const main = store.owl?.workerId;
    if (view?.id !== main) view?.close();
    loaded?.liveViews.dispose(main);
    lastWatch = '';
  });

  let lastWatch = '', next = 0;
  document.addEventListener('visibilitychange', () => {
    lastWatch = '';
    if (document.hidden) ctx.net.send({ t: 'live.watch', workerIds: [] });
  });
  const frustum = new THREE.Frustum(), matrix = new THREE.Matrix4(), at = new THREE.Vector3();
  ctx.ticks.add('render', ({ now }) => {
    if (now < next) return;
    next = now + 500;
    const candidates: { id: string; distance: number }[] = [];
    // A visitor nobody has let look sees the laptops dark: asking for their screens would bring Security.
    if (!document.hidden && mayReadTerminals()) {
      frustum.setFromProjectionMatrix(matrix.multiplyMatrices(ctx.camera.projectionMatrix, ctx.camera.matrixWorldInverse));
      for (const [id, v] of parts.views.workerViews) {
        if (store.workers.get(id)?.createdBy !== 'herdr') continue;
        v.laptop.root.getWorldPosition(at);
        const distance = at.distanceTo(ctx.camera.position);
        if (distance < 24 && frustum.containsPoint(at)) candidates.push({ id, distance });
      }
    }
    const ids = candidates.sort((a, b) => a.distance - b.distance).slice(0, 8).map(c => c.id).sort();
    const key = `${store.floor}|${ids.join(',')}`;
    if (key !== lastWatch && ctx.net.up) { lastWatch = key; ctx.net.send({ t: 'live.watch', workerIds: ids }); }
  });

  // A laptop is a desk interaction by E already. A free-pointer click also opens the screen itself.
  const ray = new THREE.Raycaster();
  let down: { x: number; y: number } | undefined;
  ctx.canvas.addEventListener('pointerdown', e => { down = e.button === 0 ? { x: e.clientX, y: e.clientY } : undefined; });
  window.addEventListener('pointerup', e => {
    const d = down; down = undefined;
    if (!d || e.target !== ctx.canvas || modalOpen() || document.pointerLockElement || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) return;
    const r = ctx.canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), ctx.camera);
    let best: { id: string; distance: number } | undefined;
    for (const [id, v] of parts.views.workerViews) {
      if (store.workers.get(id)?.createdBy !== 'herdr') continue;
      const hit = ray.intersectObject(v.laptop.root, true)[0];
      if (hit && (!best || hit.distance < best.distance)) best = { id, distance: hit.distance };
    }
    if (best) { e.stopImmediatePropagation(); open(best.id); }
  }, true);

  /** What a window other than the terminal's own (the staff card) mounts the same terminal with. The stream of the one open before it is closed. */
  return {
    mount: async (parent: HTMLElement, id: string, opts: LiveViewOptions) => {
      const module = await loadView();
      return opts.alive?.() === false ? undefined : module.mountLiveTerminal(parent, ctx.net, id, opts);
    },
  };
}

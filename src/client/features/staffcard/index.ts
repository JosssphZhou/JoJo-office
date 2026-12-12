import { deskError } from './copy';
import { tr, trf } from '../../i18n';
/**
 * The staff card: a click on any employee opens his card, which is his pane's live terminal under the
 * Chinese line over his head, and 打开终端窗口. A line said to him (desk.said) shows over his head
 * for a few seconds. Nothing here moves the camera: it works from the overview (?overview) as well as from inside
 * the office.
 */
import * as THREE from 'three';
import type { Ctx } from '../../core/context';
import type { Parts } from '../../core/parts';
import { store } from '../../state';
import { modalOpen, toast } from '../../ui/dom';
import { shortTitle, titleOf } from './logic';
import { StaffCardView } from './ui';
import { pickWorker, SaidBubbles } from './world';

/** The most a click may move between pressing and letting go and still be a click. */
const CLICK_PX = 5;

export function installStaffCard(ctx: Ctx, parts: Pick<Parts, 'views' | 'liveTerminal' | 'owl' | 'travel'>) {
  const { net, canvas, camera } = ctx;
  const views = () => parts.views.workerViews;
  let card: StaffCardView | null = null;
  const bubbles = new SaidBubbles();
  /** The name each model was last given, so a rename only redraws the name tag when the name changed. */
  const named = new WeakMap<object, string>();

  /** Employees of herdr's: the only ones with a pane to open a card for. The owl (features/owl) is the main conversation's, on no floor's list. */
  const herdrWorker = (id: string) => {
    const w = store.workers.get(id) ?? parts.owl?.worker(id);
    return w?.createdBy === 'herdr' ? w : undefined;
  };

  function open(id: string) {
    const w = herdrWorker(id);
    if (!w) return;
    card?.close();
    const view: StaffCardView = new StaffCardView(w, {
      elevator: id === store.owl?.workerId ? () => parts.travel.showElevator() : undefined,
      mountTerminal: (parent, wid, opts) => parts.liveTerminal.mount(parent, wid, opts),
      jump: (wid) => net.send({ t: 'desk.jump', workerId: wid }),
      closed: () => {
        if (card === view) card = null;
      },
    });
    card = view;
  }

  // Whom the mouse clicks on. Captured, so a card is already open (and the office's own click, which
  // stands aside for a window, does nothing) by the time the click reaches the player.
  let down: { x: number; y: number } | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    down = e.button === 0 ? { x: e.clientX, y: e.clientY } : null;
  });
  window.addEventListener(
    'pointerup',
    (e) => {
      const d = down;
      down = null;
      if (!d || e.target !== canvas || e.button !== 0 || modalOpen() || document.pointerLockElement) return;
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > CLICK_PX) return;
      const r = canvas.getBoundingClientRect();
      const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      const ids = new Set([...store.workers.values()].filter((w) => w.createdBy === 'herdr').map((w) => w.id));
      const pickable = new Map<string, { model: { root: THREE.Object3D } }>(views());
      const owl = parts.owl?.pickable();
      if (owl) {
        pickable.set(owl.id, { model: { root: owl.root } });
        ids.add(owl.id);
      }
      const id = pickWorker(camera, pickable, ids, ndc, r);
      if (id) open(id);
    },
    true,
  );

  store.on('workers', () => {
    // The name over each head: the Chinese line about what he is on, once he has one.
    for (const w of store.workers.values()) {
      const v = views().get(w.id);
      if (!v || w.createdBy !== 'herdr') continue;
      const name = shortTitle(titleOf(w));
      if ((named.get(v.model) ?? w.name) !== name) v.model.setName(name);
      named.set(v.model, name);
    }
    if (!card) return;
    const w = herdrWorker(card.id);
    if (w) card.update(w);
    else card.close();
  });
  store.on('owl', () => {
    const w = card && parts.owl?.worker(card.id);
    if (w) card!.update(w);
  });

  ctx.messages.on('desk.said', (msg) => {
    const root = views().get(msg.workerId)?.model.root;
    if (root) bubbles.add(msg.workerId, root, msg.text, performance.now());
  });
  ctx.messages.on('desk.result', (msg) => {
    if (!msg.ok) toast(msg.error ? deskError(msg.error) : tr("That did not succeed."), 'warn');
    else if (msg.error) toast(deskError(msg.error), 'warn');
    else if (msg.what === 'jump') toast(trf("Opened {0}’s terminal window", titleOf(herdrWorker(msg.workerId) ?? { name: tr("this employee"), topic: undefined })));
  });

  ctx.ticks.add('hud', ({ now }) => bubbles.tick(now, (id) => views().get(id)?.model.root));

  /** Whose card is open, for the labels over the workers' heads; and opening one (the board robots' task list and the meeting room do, and the owl, features/owl). */
  return { openId: (): string | undefined => card?.id, open };
}

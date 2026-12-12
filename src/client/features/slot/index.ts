import { tr, trf } from '../../i18n';
// The dispatcher machine: a cabinet (world.ts), turned into a slot machine for the herdr source (see
// server/herdr/dispatcher.ts). Every time a task is sent to an agent, whether the dispatch pipeline logged it
// or someone registered it by hand, the lever comes down, its three reels spin and stop one after another
// on the model, the project and the task's name, and its lights flash; as the last reel stops it prints a ticket that flies to the desk of whoever took the task on
// (ticket.ts). Under the reels it lists the last three. When a task is handed back it spits a small handful of
// coins, and when one is merged it pays the jackpot (with the merge fireworks, see features/fireworks).
// Idle, it asks for a letter: the letter box on its side (mailbox.ts) is where the boss writes to the main
// conversation, and the owl comes down for what was posted. It is drawn in the game look (look.ts).
// With nothing to read (no log and no book) and no letter box, it says 未连接 and does not turn.
//
// It stands in the info band north of the long table, in front of the task queue (CABINET in
// shared/layout.ts); the overview draws it bigger where it is.

import * as THREE from 'three';
import type { TaskDispatch } from '../../../shared/protocol';
import type { Ctx } from '../../core/context';
import { features } from '../../core/features';
import { DISPATCHER_MACHINE } from '../../../shared/dispatcher-machine';
import { store } from '../../state';
import { mesh, sceneText, toon, toonUnique } from '../../world/toon';
import { OVERVIEW } from '../overview';
import { CoinShower } from './coins';
import { History, modelOf } from './logic';
import { LOOK, roundFont } from './look';
import { addMailbox } from './mailbox';
import { H, LAND_END, paintScreen, REEL_STOPS, screenKey, SHOW_MS, W, type ScreenState } from './reels';
import { Tickets } from './ticket';

/** Coins for a task handed back and for one merged, and how long the jackpot lights last (ms). */
const HANDBACK_COINS = 12;
const JACKPOT_COINS = 90;
const JACKPOT_MS = 4500;
const BANNER_MS = 3500;
/** A merge the office already paid the jackpot for within this long is not paid again when the other source of merges reports it too. */
const SAME_MERGE_MS = 8000;

export function installSlot(ctx: Ctx) {
  const cab = ctx.office.cabinet;
  if (!cab || !DISPATCHER_MACHINE) return;
  // In the overview it stays where it stands, in the info band, drawn bigger to read from up there.
  if (OVERVIEW) cab.group.scale.setScalar(1.8);

  // The reels, on a screen of its own just in front of the cabinet's.
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d')!;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const reels = new THREE.Mesh(cab.screen.geometry, new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, transparent: true }));
  reels.position.copy(cab.screen.position);
  reels.quaternion.copy(cab.screen.quaternion);
  reels.translateZ(0.004);
  cab.screen.parent?.add(reels);
  // Nothing floats over it: its name is on the sign at its top (below), what it is doing on its own screen, and up close the letter box opens the paper.
  cab.group.updateMatrixWorld();

  // The game look on the cabinet itself: cocoa where it was night blue, cream side panels.
  const recolor: Record<string, string> = { '1b1d3a': LOOK.cocoa, '4361ee': LOOK.cream };
  cab.group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !(m.material instanceof THREE.MeshToonMaterial)) return;
    const to = recolor[m.material.color.getHexString()];
    if (to) m.material = toon(to);
  });

  // Its sign.
  cab.group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m === reels || m === cab.screen || !(m.material instanceof THREE.MeshBasicMaterial) || !m.material.map || m.position.y < 1.7) return;
    const sign = document.createElement('canvas');
    sign.width = 512;
    sign.height = 160;
    const s = sign.getContext('2d')!;
    s.fillStyle = LOOK.cocoa;
    s.fillRect(0, 0, 512, 160);
    s.fillStyle = LOOK.butter;
    s.beginPath();
    s.roundRect(14, 14, 484, 132, 30);
    s.fill();
    s.font = roundFont(900, 88);
    s.textAlign = 'center';
    s.textBaseline = 'middle';
    s.fillStyle = LOOK.cocoa;
    sceneText(s, tr('Dispatcher'), 256, 84);
    const t = new THREE.CanvasTexture(sign);
    t.colorSpace = THREE.SRGBColorSpace;
    m.material = new THREE.MeshBasicMaterial({ map: t, toneMapped: false });
  });

  // The lever on its right side, and a row of lights along the top of the screen.
  const lever = new THREE.Group();
  lever.position.set(0.45, 1.0, 0.05);
  lever.add(mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.5, 8), toon('#adb5bd'), 0, 0.25, 0, false));
  lever.add(mesh(new THREE.SphereGeometry(0.07, 14, 10), toon('#ef476f', { emissive: '#7a0b20' }), 0, 0.52, 0));
  lever.add(mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.06, 12), toon('#2b2d42'), 0, 0, 0, false));
  cab.group.add(lever);
  const bulbs: THREE.MeshToonMaterial[] = [];
  for (let i = 0; i < 7; i++) {
    const mat = toonUnique('#ffd166');
    mat.emissive = new THREE.Color('#000000');
    bulbs.push(mat);
    cab.group.add(mesh(new THREE.SphereGeometry(0.028, 10, 8), mat, -0.3 + i * 0.1, 1.64, 0.2, false));
  }

  addMailbox(ctx, cab);
  const tickets = new Tickets(ctx);
  store.on('floor', () => tickets.clear());
  const coins = new CoinShower(ctx.scene);
  const history = new History();
  const queue: TaskDispatch[] = [];
  let connected = false;
  let current: { d: TaskDispatch; start: number; printed?: boolean } | null = null;
  let banner: { text: string; until: number } | null = null;
  let jackpotUntil = 0;
  let jackpotAt = -Infinity;

  /** Coins out of the tray under the screen, thrown out in front of the cabinet. */
  const pay = (n: number, up?: number) => {
    // The cabinet is the office's: on a map of its own (the castle, the station) there's nothing to pay out of.
    if (!ctx.inOffice()) return;
    cab.group.updateMatrixWorld();
    const from = cab.group.localToWorld(new THREE.Vector3(0, 0.45, 0.4));
    const forward = new THREE.Vector3(0, 0, 1).transformDirection(cab.group.matrixWorld);
    const scale = cab.group.getWorldScale(new THREE.Vector3()).x;
    coins.spawn(from, forward, cab.group.getWorldPosition(new THREE.Vector3()).y, n, scale, up);
  };
  const jackpot = (now: number) => {
    if (now - jackpotAt < SAME_MERGE_MS) return;
    jackpotAt = now;
    jackpotUntil = now + JACKPOT_MS;
    pay(JACKPOT_COINS, 4.2);
    const top = cab.group.localToWorld(new THREE.Vector3(0, 2.1, 0.3));
    ctx.confetti.burst(top.x, top.y, top.z, 120);
  };
  const handBack = (task: string, now: number) => {
    banner = { text: trf('Handed back: {0}', task), until: now + BANNER_MS };
    pay(HANDBACK_COINS);
  };

  /** What the employee called `name` on this floor says about himself (his model, for one), if he's here. */
  const staffOf = (name: string) => [...store.workers.values()].find((w) => w.name === name)?.staff;
  const spin = (d: TaskDispatch) => {
    history.add({ ...d, model: modelOf(d.model, staffOf(d.target)) });
    queue.push(d);
    if (queue.length > 3) queue.shift();
  };
  ctx.messages.on('dispatcher.state', (m) => {
    connected = m.connected;
  });
  ctx.messages.on('task.dispatch', ({ t: _t, ...d }) => spin(d));
  ctx.messages.on('task.stage', (m) => {
    history.mark(m.target, m.stage);
    const now = performance.now();
    if (m.stage === 'returned') handBack(m.task, now);
    else {
      banner = { text: trf('Merged: {0}', m.task), until: now + JACKPOT_MS };
      jackpot(now);
    }
  });
  // The merge fireworks (a pull request merged on GitHub) pay the jackpot too, whether or not a registered task is behind it.
  ctx.messages.on('merge.celebrate', () => jackpot(performance.now()));
  // A dispatch to try it with from the console or a screenshot: __slot('gpt-6.1-sol', 'agent-office', '派活机', 'letter-fix')
  // (the last is who takes it on, whose desk the ticket flies to), and __slot.connect(true), __slot.coins(), __slot.jackpot().
  const trial = (model: string, project: string, task: string, target = task) => spin({ model, project, task, target, ts: Date.now() });
  (window as unknown as { __slot: unknown }).__slot = Object.assign(trial, {
    connect: (on: boolean) => void (connected = on),
    coins: () => handBack('trial', performance.now()),
    jackpot: () => jackpot(performance.now()),
    tickets,
  });

  const screen: ScreenState = { connected: false, mailbox: features.mailbox, shown: null, t: Infinity, now: 0, history: history.entries, banner: '', jackpot: false };
  let painted = '';
  ctx.ticks.add('world', ({ now, dt }) => {
    // The last reel has stopped: a ticket out of the tray, off to whoever took the task on.
    if (current && !current.printed && now - current.start >= REEL_STOPS[2]) {
      current.printed = true;
      cab.group.updateMatrixWorld();
      // Like the coins, only out of the office's own cabinet.
      if (ctx.inOffice()) tickets.print(cab.group.localToWorld(new THREE.Vector3(0, 0.95, 0.42)), current.d);
    }
    tickets.update(now);
    if (current && now - current.start >= SHOW_MS) current = null;
    // A burst of dispatches does not make each wait its full turn.
    if ((!current || (queue.length && now - current.start >= REEL_STOPS[2] + 2500)) && queue.length && connected) {
      current = { d: queue.shift()!, start: now };
    }
    const t = current ? now - current.start : Infinity;
    const jackpotOn = now < jackpotUntil;
    if (banner && now >= banner.until) banner = null;
    // The lever: down hard as it starts, back up over half a second.
    lever.rotation.x = t < 150 ? (t / 150) * 1.1 : t < 700 ? 1.1 * (1 - (t - 150) / 550) : 0;
    // The lights chase while it spins, flash together once it's landed (and all the faster for the jackpot), and rest lit.
    bulbs.forEach((b, i) => {
      const on = jackpotOn ? Math.floor(now / 80) % 2 === 0 : t < REEL_STOPS[2] ? Math.floor(now / 90) % 7 === i : t < LAND_END ? Math.floor(now / 160) % 2 === 0 : connected;
      b.emissive.set(on ? '#ffb703' : '#000000');
    });
    coins.update(dt);
    // Idle (nothing on the reels), it shows its pictures and asks for a letter; the last dispatches are in the list.
    const shown = current?.d;
    Object.assign(screen, {
      connected,
      shown: shown ? { key: shown.key, target: shown.target, model: modelOf(shown.model, staffOf(shown.target)), project: shown.project ?? '', task: shown.task, ts: shown.ts } : null,
      t,
      now,
      banner: jackpotOn ? tr('Jackpot') : banner?.text ?? '',
      jackpot: jackpotOn,
    });
    const key = screenKey(screen);
    if (key !== painted) {
      painted = key;
      paintScreen(g, screen);
      tex.needsUpdate = true;
    }
  });
}

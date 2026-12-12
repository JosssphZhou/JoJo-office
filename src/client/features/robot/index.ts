import * as THREE from 'three';
import { OFFLINE_ROBOT, ROBOT, ROBOT_PATH, type RobotReply, type RobotState } from '../../../shared/robot';
import type { Ctx } from '../../core/context';
import { features } from '../../core/features';
import { aside, hintTitle, key, onE } from '../../core/hint';
import { tr } from '../../i18n';
import { visiting } from '../../shared/visitor';
import { store } from '../../state';
import { h, modalOpen } from '../../ui/dom';
import { robotHeadLabel } from './label';
import { openRobotLetter, openRobotReply, readRobotReply } from './ui';
import type { RobotView } from './world';

declare module '../../world/types' { interface InteractKinds { robot: true; } }

export function installRobot(ctx: Ctx) {
  let state: RobotState = OFFLINE_ROBOT;
  let reply: RobotReply | undefined;
  let speaking = false;
  const online = () => state.gateway && state.device.connected;
  ctx.interactions.define('robot', {
    reach: 3.5,
    hint: () => ({ k: String(online()), parts: [hintTitle(tr('Robot')), aside(tr(online() ? 'Robot online' : 'Robot offline')), key('E', tr('Talk'))] }),
    use: onE(() => { if (features.robot && !visiting()) openRobotLetter(received, state); }),
  });
  const robot: RobotView | undefined = ctx.office.robot;
  if (!features.robot || visiting() || !robot) return;
  const full = h('button.robot-preview', { type: 'button', 'aria-label': tr('Robot reply') });
  const say = h('button.robot-say', { type: 'button' }, tr('Let robot read'));
  const bubble = h('div.robot-bubble', {}, full, say);
  const overlay = h('div.robot-overlay', {}, bubble);
  const label = robotHeadLabel(ctx, robot.group);
  label.set(state);
  document.body.append(overlay);
  bubble.hidden = true;
  full.onclick = () => { if (reply?.text) openRobotReply(reply.text, () => void speak()); };
  say.onclick = () => void speak();
  // In mouse-look the crosshair is the pointer. A click at the projected bubble still uses its controls.
  ctx.canvas.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !ctx.player.hasMouse || overlay.hidden || bubble.hidden || modalOpen()) return;
    const x = innerWidth / 2, y = innerHeight / 2;
    const contains = (el: HTMLElement) => { const r = el.getBoundingClientRect(); return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; };
    if (!contains(bubble)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (contains(say)) void speak();
    else if (reply?.text) openRobotReply(reply.text, () => void speak());
  }, true);
  async function speak() {
    if (!reply?.replyId || speaking) return;
    speaking = true;
    say.disabled = true;
    try { await readRobotReply(reply.replyId); }
    finally { speaking = false; say.disabled = false; }
  }
  function received(r: RobotReply) {
    reply = r;
    full.textContent = (r.text ?? '').slice(0, 82) + ((r.text?.length ?? 0) > 82 ? '…' : '');
    bubble.hidden = false;
  }
  const placed = { ...robot.collider };
  let shown = false;
  let pending = false, next = 0;
  async function ask() {
    if (pending) return;
    pending = true;
    try {
      const res = await fetch(ROBOT_PATH.status, { cache: 'no-store', signal: AbortSignal.timeout(7000) });
      state = res.ok ? await res.json() as RobotState : OFFLINE_ROBOT;
    } catch { state = OFFLINE_ROBOT; }
    finally { pending = false; next = Date.now() + 4000; }
    robot!.apply(state);
    label.set(state);
    ctx.hint.invalidate();
  }
  const anchor = new THREE.Vector3();
  ctx.ticks.add('world', () => {
    shown = ctx.inOffice() && !ctx.upTop() && store.floor === ROBOT.floor;
    robot.group.visible = shown;
    robot.it.off = !shown;
    Object.assign(robot.collider, shown ? placed : { minX: 1e6, maxX: 1e6, minZ: 1e6, maxZ: 1e6 });
    if (shown && !document.hidden && Date.now() >= next) void ask();
  });
  ctx.usables.add({ usable: () => shown ? [robot.it] : [], pickable: () => robot.group });
  ctx.ticks.add('hud', () => {
    label.tick(shown && !document.hidden);
    const distance = Math.hypot(ctx.player.pos.x - ROBOT.x, ctx.player.pos.z - ROBOT.z);
    anchor.set(ROBOT.x, ROBOT.deskY + 1.05, ROBOT.z).project(ctx.camera);
    overlay.hidden = bubble.hidden || !shown || document.hidden || modalOpen() || distance > 12 || anchor.z > 1 || Math.abs(anchor.x) > 1 || Math.abs(anchor.y) > 1;
    if (overlay.hidden) return;
    const x = (anchor.x + 1) / 2 * innerWidth, y = (1 - anchor.y) / 2 * innerHeight;
    overlay.style.left = `${Math.max(overlay.offsetWidth / 2 + 12, Math.min(innerWidth - overlay.offsetWidth / 2 - 12, x))}px`;
    overlay.style.top = `${Math.max(overlay.offsetHeight + 12, Math.min(innerHeight - 12, y))}px`;
  });
  // The same real feature used by isolated browser evidence, with no synthetic message injection.
  (window as unknown as Record<string, unknown>).__robot = { ask, ready: robot.ready };
}

import * as THREE from 'three';
import { ROBOT, type RobotState } from '../../../shared/robot';
import type { Ctx } from '../../core/context';
import { tr } from '../../i18n';
import type { IconName } from '../../ui/kit/icons';
import { disposeSprite, textSprite } from '../../world/toon';
import { hudBoxes } from '../label-layout/hud';
import { overlaps, type Box } from '../label-layout/layout';
import { LABELS } from '../label-layout/policy';
import { spriteBox } from '../label-layout/project';

/** One phrase over the head: what the robot is doing, or that it is asleep. Gateway, device and battery are in the E panel. */
export function robotMood(s: RobotState): { text: string; icon: IconName; bg: string } {
  if (!s.gateway || !s.device.connected) return { text: tr('Robot asleep'), icon: 'moon', bg: 'quiet' };
  if (s.audio.tts_active) return { text: tr('Robot speaking'), icon: 'volume-2', bg: 'warning' };
  if (s.wake_gate.state === 'listening' || s.wake_gate.state === 'awake') return { text: tr('Robot listening'), icon: 'mic', bg: 'info' };
  return { text: tr('Standby'), icon: 'bot', bg: 'surface' };
}

type Level = 'icon' | 'name';
/** Same pixel heights as an employee's head label. */
const PX: Record<Level, number> = { icon: 24, name: 32 };
/** Gap between the top of the robot and the bottom of its label (m). */
const OVER = .08;
const inside = (a: Box, b: Box) => a.left >= b.left && a.top >= b.top && a.left + a.width <= b.left + b.width && a.top + a.height <= b.top + b.height;

/** The employee head-label rules on the robot: anchored over its head, words near, an icon far, gone past `LABELS.far`. */
export function robotHeadLabel(ctx: Ctx, group: THREE.Group) {
  let key = '';
  let sprites: Record<Level, THREE.Sprite> | undefined;
  let level: Level | undefined;
  const top = new THREE.Box3(), part = new THREE.Box3();
  /** Where the label sits: just over the robot's highest point now (its head is up when awake, down asleep). */
  const anchorY = () => {
    top.makeEmpty();
    for (const c of group.children) if (!(c instanceof THREE.Sprite)) top.union(part.setFromObject(c));
    return top.isEmpty() ? ROBOT.deskY + .72 : top.max.y - group.getWorldPosition(new THREE.Vector3()).y + OVER;
  };
  return {
    set(state: RobotState) {
      const mood = robotMood(state);
      const next = `${mood.text}|${mood.icon}|${mood.bg}`;
      if (next === key) return;
      key = next;
      if (sprites) for (const s of Object.values(sprites)) { s.removeFromParent(); disposeSprite(s); }
      sprites = { icon: textSprite('', { icon: mood.icon, bg: mood.bg, size: 36 }), name: textSprite(mood.text, { icon: mood.icon, bg: mood.bg, size: 36 }) };
      for (const s of Object.values(sprites)) {
        // ambient-labels moves every sprite with text; this one keeps its own anchor and size.
        s.userData.text = undefined;
        s.userData.base = s.scale.clone();
        s.center.set(.5, 0);
        s.position.set(0, ROBOT.deskY + .72, 0);
        s.visible = false;
        group.add(s);
      }
    },
    tick(shown: boolean) {
      if (!sprites) return;
      sprites.icon.visible = sprites.name.visible = false;
      const { canvas, camera, player } = ctx;
      const W = canvas.clientWidth, H = canvas.clientHeight;
      if (!shown || !W || !H) { level = undefined; return; }
      const y = anchorY();
      sprites.icon.position.y = sprites.name.position.y = y;
      const from = document.documentElement.classList.contains('overview') ? camera.position : player.pos;
      const distance = Math.hypot(from.x - ROBOT.x, from.z - ROBOT.z);
      const levels: Level[] = distance <= (level === 'name' ? LABELS.leave : LABELS.near) ? ['name', 'icon'] : distance <= (level ? LABELS.farLeave : LABELS.far) ? ['icon'] : [];
      camera.updateMatrixWorld();
      const panels = hudBoxes(canvas), viewport = { left: 8, top: 8, width: W - 16, height: H - 16 };
      level = undefined;
      for (const l of levels) {
        const s = sprites[l];
        s.scale.copy(s.userData.base);
        const raw = spriteBox(s, camera, W, H);
        if (!raw) continue;
        s.scale.multiplyScalar(PX[l] / raw.height);
        const box = spriteBox(s, camera, W, H);
        if (!box || !inside(box, viewport) || panels.some(p => overlaps(box, p, 6))) continue;
        s.visible = true;
        level = l;
        break;
      }
    },
  };
}

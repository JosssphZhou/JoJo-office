import { STATUS_KEYS, statusText } from '../../i18n/worker-status';
import { tr } from '../../i18n';
import type * as THREE from 'three';
import type { IconName } from '../../ui/kit/icons';
import type { WorkerStatus, WorkerTask } from '../../../shared/protocol';
import { isAsleep, type ShownPr } from '../../../shared/status';
import { PR_ICON, prInk, prText } from '../../shared/pr-label';
import { cardSprite, textSprite } from '../toon';
import { plainText } from '../scene-text';
import { NAME_TAG_SIZE, TASK_CARD } from '../scene-type';
import { shortTitle } from '../../shared/worker-title';

/** How high a worker's labels hang (m): its name tag, the tip of its task card's tail just over the name (down by the head and
 * off the boards on the wall), and a status bubble clear of the name. */
export const LABEL_Y = { name: 1.6, card: 1.76, bubble: 2.08 } as const;

/** A label drawn over whatever stands between it and the camera, as a game draws its name tags: never behind a laptop. */
export function onTop<T extends THREE.Sprite>(sprite: T): T {
  sprite.material.depthTest = false;
  return sprite;
}

/** A worker's name tag: a small cream sign with the short form of its name (the task card has the whole of it). */
export const nameTagSprite = (name: string): THREE.Sprite => Object.assign(onTop(textSprite(shortTitle(name), { bg: 'primary', size: NAME_TAG_SIZE })), { name: 'worker-name' });

// What a worker shows of how it's getting on: its status light, and the bubble or task card over its head.

export const STATUS_BULB: Record<string, string> = {
  starting: '#adb5bd',
  idle: '#8ecae6',
  working: '#ffd166',
  needs_input: '#ef476f',
  done: '#06d6a0',
  exited: '#6c757d',
  offline: '#6c757d',
};

/** A worker that needs you: its bubble is the red of its light, in white capitals, and its card is outlined in it (unless a pull request's color is). */
const NEEDS_YOU = { text: plainText(tr(STATUS_KEYS.needs_input)), bg: STATUS_BULB.needs_input, color: '#ffffff', size: 46, card: '#ffc2d1' };

/** The icon of each status. It is written here and not read from the dictionary's emoji, so it stays when the copy loses them. */
const STATUS_ICON: Record<string, IconName> = { starting: 'hourglass', idle: 'message-square', working: 'keyboard', needs_input: 'hand', done: 'circle-check', exited: 'moon', offline: 'moon' };

/** Status pill on a worker's task card: background and text color. */
const TASK_CHIP: Record<string, [string, string]> = {
  starting: [STATUS_BULB.starting, '#2b2d42'],
  idle: [STATUS_BULB.idle, '#2b2d42'],
  working: [STATUS_BULB.working, '#2b2d42'],
  needs_input: [STATUS_BULB.needs_input, '#ffffff'],
  done: [STATUS_BULB.done, '#2b2d42'],
  exited: [STATUS_BULB.exited, '#ffffff'],
  offline: [STATUS_BULB.offline, '#ffffff'],
};

/** The pill of a worker whose worktree was deleted outside the office. */
const LOST_CHIP: [string, string] = ['#ffb703', '#2b2d42'];

/** Not working on or waiting for something more: its pull request is shown in place of ready / done / asleep. */
const showsPr = (status: WorkerStatus, pr: ShownPr | undefined) => !!pr && status !== 'working' && status !== 'needs_input' && status !== 'starting';

/** The pill across the top of a task card: [text, background, text color]. Words only, no emoji. */
export function chipFor(status: WorkerStatus, lost: boolean, pr: ShownPr | undefined): [string, string, string] {
  if (lost) return [tr("🌿 WORKTREE DELETED").replace(/^\S+\s/u, ''), ...LOST_CHIP];
  if (showsPr(status, pr)) return [prText(pr!).toUpperCase(), prInk(pr!), '#ffffff'];
  return [statusText(status), ...(TASK_CHIP[status] ?? TASK_CHIP.idle)];
}

/**
 * The bubble (or the task card) over a worker's head, and a key that changes whenever it would look
 * different: `draw` makes it, or null for none.
 */
export function bubbleFor(status: WorkerStatus, bounce: boolean, task: WorkerTask | undefined, pr: ShownPr | undefined, lost: boolean): { key: string; draw(): THREE.Sprite | null } {
  const hot = status === 'needs_input' || (status === 'done' && bounce);
  const asking = status === 'needs_input' && !lost;
  const bg = hot ? (status === 'done' ? '#caffbf' : NEEDS_YOU.card) : status === 'working' ? '#ffec99' : '#fffaf3';
  const border = pr ? prInk(pr) : asking ? NEEDS_YOU.bg : undefined;
  const prLabel = showsPr(status, pr) ? prText(pr!) : undefined;
  const shown = status === 'needs_input' || (status === 'done' && bounce) || status === 'working';
  const icon: IconName | undefined = prLabel ? PR_ICON[pr!.state] : lost ? 'branch' : shown ? STATUS_ICON[status] : undefined;
  const bubble = lost
    ? plainText(tr("🌿 worktree deleted"))
    : prLabel ?? (status === 'needs_input' ? NEEDS_YOU.text : status === 'done' && bounce ? plainText(tr("✅ done!")) : status === 'working' ? plainText(tr("⌨️ working")) : '');
  const key = `${lost}|${border}|${prLabel}|${pr && prText(pr)}|${icon}|${task ? `${status}|${bounce}|${task.name}|${task.summary}` : bubble}`;
  return {
    key,
    draw: () => {
      if (task) {
        const [text, chipBg, color] = chipFor(status, lost, pr);
        // Busy, the pill says what it is doing: its pull request has a pill of its own beside it.
        const beside = pr && !lost && !showsPr(status, pr) ? { text: prText(pr).toUpperCase(), bg: prInk(pr), color: '#ffffff', icon: PR_ICON[pr.state] } : undefined;
        return cardSprite({ chip: { text, bg: chipBg, color, icon: lost ? 'branch' : showsPr(status, pr) ? PR_ICON[pr!.state] : STATUS_ICON[status] }, extra: beside, title: task.name, titleLines: 1, body: task.summary, bodyLines: 1, maxWidth: TASK_CARD.oneLineWidth, bg: isAsleep(status) ? '#e9ecef' : bg, border });
      }
      if (asking) return textSprite(bubble, { bg: NEEDS_YOU.bg, color: NEEDS_YOU.color, size: NEEDS_YOU.size, border: pr && border, icon: 'hand' });
      return bubble || icon ? textSprite(bubble, { bg: lost ? LOST_CHIP[0] : bg, size: 38, border, icon }) : null;
    },
  };
}

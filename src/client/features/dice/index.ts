import { tr, trf } from '../../i18n';
/**
 * The lobby's dice table (shared/dice.ts): E at the table, or sitting at it, asks the office to throw. Whatever it
 * throws (dice.rolled), every page on the floor tumbles the same way for two seconds and lands on the same faces,
 * and the throw floats over the table for a while after. Walking in after a throw, the dice lie as they landed and
 * the hint at the table says who threw what; the throw doesn't float again.
 */
import * as THREE from 'three';
import { DICE_EVERY_MS, DICE_ROLL_MS, DICE_SHOW_MS, type DiceFaces, type DiceThrow } from '../../../shared/dice';
import type { Ctx } from '../../core/context';
import { aside, hintTitle, key, onE } from '../../core/hint';
import { disposeSprite, textSprite } from '../../world/toon';
import { plan, pose, type Tumble } from './tumble';

// The kinds of thing you can use that this defines (see InteractKinds in world/types.ts).
declare module '../../world/types' {
  interface InteractKinds {
    dice: true;
  }
}

/** How far you can be from the table, aiming at it, to throw. */
const REACH = 3;
/** How the throw floats in over the table and how it fades away (ms). */
const RISE_MS = 350;
const FADE_MS = 600;

interface Throw {
  tumble: Tumble;
  faces: DiceFaces;
  by: string;
  /** performance.now() when this page heard of it. */
  started: number;
  label?: THREE.Sprite;
}

export function installDice(ctx: Ctx) {
  const table = ctx.office.diceTable;
  // Lying on the table before anyone has thrown: a five and a two, as on every page.
  const idle = plan(0x5eed, [5, 2], 0);

  let current: Throw | null = null;
  /** The throw the dice are lying on (or tumbling to), for the hint; null before the first. */
  let last: DiceThrow | null = null;
  let asked = -Infinity;
  const tumbling = () => !!current && performance.now() - current.started < DICE_ROLL_MS;

  /** Walking onto a floor: the dice lie as its last throw left them, or as they started, with nothing floating. */
  function lie(thrown: DiceThrow | undefined) {
    clearLabel();
    current = null;
    last = thrown ?? null;
    const rest = thrown ? plan(thrown.seed, thrown.faces, thrown.from) : idle;
    table.dice.forEach((die, i) => pose(rest, i, Infinity, die));
  }
  /** Who threw what, as the hint and the floating throw say it: 「老板 6 + 4 = 10」. */
  const sum = ([a, b]: DiceFaces) => `${a} + ${b} = ${a + b}`;
  lie(undefined);

  /** E at the table, or sitting at it: ask the office to throw. Nothing while the dice are still tumbling. */
  function roll() {
    const now = performance.now();
    if (!table.shown || tumbling() || now - asked < DICE_EVERY_MS) return;
    asked = now;
    ctx.net.send({ t: 'dice.roll' });
  }

  ctx.interactions.define('dice', {
    reach: REACH,
    hint: () =>
      tumbling()
        ? { k: 'rolling', parts: [hintTitle(tr('Dice table')), aside(tr('the dice are rolling'))] }
        : { k: `last|${last?.at ?? ''}`, parts: [hintTitle(tr('Dice table')), ...(last ? [aside(trf('Last throw: {0}', `${last.by} ${sum(last.faces)}`))] : []), key('E', tr('Throw the dice'))] },
    use: onE(() => roll()),
  });

  function clearLabel() {
    if (!current?.label) return;
    current.label.removeFromParent();
    disposeSprite(current.label);
    current.label = undefined;
  }

  ctx.messages.on('welcome', (msg) => lie(msg.dice));
  ctx.messages.on('floor.enter', (msg) => lie(msg.dice));
  ctx.messages.on('dice.rolled', (msg) => {
    clearLabel();
    last = { faces: msg.faces, seed: msg.seed, from: msg.from, by: msg.by, at: msg.at };
    current = { tumble: plan(msg.seed, msg.faces, msg.from), faces: msg.faces, by: msg.by, started: performance.now() };
    if (table.shown) ctx.sound.dice({ x: table.above.x, y: 0.8, z: table.above.z }, current.tumble.hits);
  });

  ctx.ticks.add('world', () => {
    if (!current || !table.shown) return;
    const ms = performance.now() - current.started;
    table.dice.forEach((die, i) => pose(current!.tumble, i, ms / 1000, die));
    if (ms < DICE_ROLL_MS) return;
    const shown = ms - DICE_ROLL_MS;
    if (shown > DICE_SHOW_MS + FADE_MS) {
      clearLabel();
      return;
    }
    if (!current.label) {
      current.label = textSprite(trf('{0} threw {1}', current.by, sum(current.faces)), { bg: 'sign', size: 64, emoji: 'keep' });
      table.group.add(current.label);
    }
    const rise = Math.min(1, shown / RISE_MS);
    const fade = shown > DICE_SHOW_MS ? 1 - (shown - DICE_SHOW_MS) / FADE_MS : 1;
    current.label.position.copy(table.above).setY(table.above.y + 0.15 * (1 - (1 - rise) ** 2));
    current.label.material.opacity = Math.max(0, Math.min(rise, fade));
  });

  return { roll };
}

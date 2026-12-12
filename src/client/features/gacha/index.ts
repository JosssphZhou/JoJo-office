import { tr, trf } from '../../i18n';
/**
 * The lobby's coin jar and capsule machine (world.ts, shared/gacha.ts). A merge drops a coin in the jar, for the whole
 * floor to hear. E at the machine, for the boss, spends GACHA_PRICE coins on a capsule: the coins fly into the slot,
 * the crank turns, a capsule rolls out and opens, and the boss's page shows what was in it (ui.ts), in the dressing
 * room now for anyone to put on. Short of coins, the flap rattles and the hint says how many more; with every prize
 * out, a little tune instead. Friends and visitors see the jar fill and the machine turn, and can't draw. Only in the
 * real office's lobby (gachaTable): not on other floors, not in the visitor office.
 */
import type * as THREE from 'three';
import { GACHA_PRICE, coinsShort, prizesLeft, type PrizeId, type Rarity } from '../../../shared/gacha';
import type { Ctx } from '../../core/context';
import { features } from '../../core/features';
import { aside, hintTitle, key, onE } from '../../core/hint';
import { store } from '../../state';
import type { Modal } from '../../ui/dom';
import { WEAR_BY_ID } from '../../world/character/wear-catalog';
import { disposeSprite, textSprite } from '../../world/toon';
import { TileArt } from '../wardrobe/thumbs';
import { TURN } from './machine';
import { openPrizeCard } from './ui';

// The kinds of thing you can use that this defines (see InteractKinds in world/types.ts).
declare module '../../world/types' {
  interface InteractKinds {
    gacha: true;
    coinjar: true;
  }
}

/** How far you can be from the machine, aiming at it, to draw; from the jar, to read it. */
const REACH = 2.6;
/** How long the line about a draw floats over the machine once the capsule is open, and how long it takes to fade (ms). */
const SHOW_MS = 6000;
const FADE_MS = 600;
/** A draw this page asked for, if the machine turns this soon after (ms): its card is this page's to show. */
const MINE_MS = 5000;

interface Draw {
  prize: PrizeId;
  rarity: Rarity;
  by: string;
  /** This page asked for it: the card is shown here. */
  mine: boolean;
  /** The capsule is open: the card is up (if it's this page's) and the line floats. */
  opened: boolean;
  label?: THREE.Sprite;
  /** performance.now() when the capsule opened. */
  openedAt?: number;
}

export function installGacha(ctx: Ctx) {
  const corner = ctx.office.gacha;
  const { jar, machine } = corner;
  const where = () => {
    const p = machine.slot();
    return { x: p.x, y: p.y, z: p.z };
  };

  let draw: Draw | null = null;
  let asked = -Infinity;
  let art: TileArt | null = null;
  let card: Modal | null = null;

  const won = () => new Set<string>(store.gacha?.won ?? []);
  const turning = () => machine.since < TURN.reveal;
  const short = () => coinsShort(store.gacha?.coins ?? 0);
  const allOut = () => !!store.gacha && prizesLeft(won()).length === 0;

  function hint() {
    const title = hintTitle(tr('Capsule machine'));
    if (turning()) return { k: 'turning', parts: [title, aside(tr('The machine is turning'))] };
    if (!store.gachaDraws) return { k: 'not yours', parts: [title, aside(tr('Boss only'))] };
    if (allOut()) return { k: 'all out', parts: [title, aside(tr('All collected')), key('E', tr('Cheer'))] };
    const n = short();
    if (n) return { k: `short|${n}`, parts: [title, aside(trf('{0} more coins to draw', n)), key('E', tr('Draw a capsule'))] };
    return { k: 'draw', parts: [title, aside(trf('{0} coins a draw', GACHA_PRICE)), key('E', tr('Draw a capsule'))] };
  }

  /** E at the machine: a draw, if this page may and there are coins enough; otherwise the flap rattles, or a tune with every prize out. */
  function press() {
    if (!corner.shown || !store.gacha || !store.gachaDraws || turning()) return;
    if (allOut()) return ctx.sound.allCollected(where());
    if (short()) {
      machine.rattle();
      ctx.sound.flapRattle(where());
      return;
    }
    const now = performance.now();
    if (now - asked < 1000) return;
    asked = now;
    ctx.net.send({ t: 'gacha.draw' });
  }

  ctx.interactions.define('gacha', { reach: REACH, hint, use: onE(() => press()) });
  ctx.interactions.define('coinjar', {
    reach: REACH,
    hint: () => ({ k: `${store.gacha?.coins ?? 0}`, parts: [hintTitle(tr('Coin jar')), aside(trf('{0} coins', store.gacha?.coins ?? 0))] }),
    // Nothing to press: a look at it says how many coins there are.
    use: () => {},
  });

  /** The card for this page's draw: what was in the capsule, drawn on a little you as the dressing room draws it. */
  function showCard(d: Draw) {
    const item = WEAR_BY_ID.get(d.prize);
    if (!item) return;
    card?.close();
    const pictures = (art ??= new TileArt(ctx.renderer));
    const picture = pictures.canvas(item, { look: store.profile.look, name: store.profile.name, color: store.profile.color, king: features.king, theme: store.theme.active });
    card = openPrizeCard(tr(item.name), d.rarity, picture, () => {
      card = null;
      pictures.clear();
    });
  }

  function clearLine() {
    if (!draw?.label) return;
    draw.label.removeFromParent();
    disposeSprite(draw.label);
    draw.label = undefined;
  }

  /** Walking onto a floor: the jar as it is there, the machine's sign, and no draw half shown. */
  function arrive() {
    clearLine();
    draw = null;
    if (store.gacha) jar.set(store.gacha.coins, store.gacha.earned);
    machine.sign(allOut());
  }
  ctx.messages.on('welcome', arrive);
  ctx.messages.on('floor.enter', arrive);

  ctx.messages.on('gacha.coins', (msg) => {
    machine.sign(allOut());
    if (!corner.shown || !store.gacha) return;
    // A merge: a coin falls in, and lands with a ding the whole floor hears. Otherwise (a draw paid for) the jar just shows it.
    if (msg.dropped) jar.drop(msg.coins, msg.earned, () => ctx.sound.coinDing(jar.mouth()));
    else jar.set(msg.coins, msg.earned);
  });

  ctx.messages.on('gacha.drawn', (msg) => {
    if (!corner.shown) return;
    clearLine();
    const mine = performance.now() - asked < MINE_MS;
    if (mine) asked = -Infinity;
    draw = { prize: msg.prize, rarity: msg.rarity, by: msg.by, mine, opened: false };
    corner.draw(msg.rarity);
    ctx.sound.capsuleDraw(where(), { coins: TURN.coins, crank: TURN.crank, out: TURN.out[0], open: TURN.open[0] });
  });

  // Once the capsule is open: the card on the page that drew, and over the machine for everyone, who drew what.
  ctx.ticks.add('world', () => {
    if (!draw || !corner.shown) return;
    if (!draw.opened && machine.since >= TURN.reveal) {
      draw.opened = true;
      draw.openedAt = performance.now();
      if (draw.mine) showCard(draw);
      const name = WEAR_BY_ID.get(draw.prize)?.name;
      draw.label = textSprite(trf('{0} drew {1}', draw.by, name ? tr(name) : draw.prize), { bg: 'sign', size: 64, emoji: 'keep' });
      draw.label.position.copy(machine.above());
      corner.group.add(draw.label);
    }
    if (!draw.label || draw.openedAt === undefined) return;
    const ms = performance.now() - draw.openedAt;
    if (ms > SHOW_MS + FADE_MS) {
      clearLine();
      draw = null;
      return;
    }
    draw.label.material.opacity = ms > SHOW_MS ? 1 - (ms - SHOW_MS) / FADE_MS : Math.min(1, ms / 300);
  });

  // Debug handle, for checking it from the console and in screenshots.
  (globalThis as unknown as Record<string, unknown>).__gacha = { corner, press, draw: () => draw, card: () => card };
}

// The cards on the page: a slot for each card in the file, in the file's order, each holding its card (stage.ts)
// with its portrait standing in its window when it has one (portrait.ts), else its figure: the boss's own figure
// when there is one (blocks.ts), else the office's. A card whose numbers and language have not changed is left as
// it is, so reading the file again never jolts a card in the hand.
import { NO_CARD_FIGURES, type CardFigures } from '../../shared/card-figures';
import type { LevelCards } from '../../shared/level-cards';
import { blockFigure, propOf } from './blocks';
import { lookOf } from './looks';
import { portraitStandee } from './portrait';
import { CardView } from './stage';
import { voxelEmployee } from './voxels';
import { cardLanguage, cardWords } from './words';

const shown = new Map<string, { view: CardView; data: string }>();

/** What the page says when there are no cards to show: a status word only. */
function empty(word: string) {
  const p = document.createElement('p');
  p.className = 'lc-empty';
  p.textContent = word;
  return p;
}

/** Puts `data`'s cards in `deck`, null when the file could not be read, each with its portrait from `portraits`
 * (by its file's name) or `figures`' figure. */
export function showDeck(deck: HTMLElement, data: LevelCards | null, figures: CardFigures = NO_CARD_FIGURES, portraits: ReadonlyMap<string, HTMLImageElement> = new Map()) {
  if (!data?.cards.length) {
    for (const { view } of shown.values()) view.dispose();
    shown.clear();
    deck.replaceChildren(empty(data ? cardWords().noData : cardWords().offline));
    return;
  }
  const slots = data.cards.map((card) => {
    const prop = propOf(card, figures);
    const portrait = portraits.get(card.portrait);
    const json = JSON.stringify([card, figures.figure, prop, cardLanguage(), !!portrait]);
    let entry = shown.get(card.id);
    if (!entry) shown.set(card.id, (entry = { view: new CardView(), data: '' }));
    if (entry.data !== json) {
      const look = lookOf(card);
      const figure = figures.figure;
      entry.view.show(card, look, () => (portrait ? portraitStandee(portrait, card.portraitWidth) : figure ? blockFigure(figure, prop) : voxelEmployee()), portrait);
      entry.data = json;
    }
    return entry.view.slot;
  });
  const ids = new Set(data.cards.map((c) => c.id));
  for (const [id, { view }] of shown) {
    if (ids.has(id)) continue;
    view.dispose();
    shown.delete(id);
  }
  // Moving a slot lets go of a card in the hand: only when the order changed.
  if (slots.length !== deck.children.length || slots.some((s, i) => deck.children[i] !== s)) deck.replaceChildren(...slots);
}

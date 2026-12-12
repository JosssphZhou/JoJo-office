// The level-up cards outside the office, Vite dev only. http://localhost:5173/lab/level-cards.html shows the
// fixture's cards as the page at /cards does, to pick up and turn; with ?flat it shows their faces as painted
// (cards/face.ts), to hold up against the reference photo; with ?zh it shows them in Chinese (cards/words.ts).
// window.showCards(json) shows the cards in any file of the same shape instead; window.paintFaces(json) paints
// their faces and returns each as a PNG data URL. Once the fixture is up, window.__ready holds how many cards it had.
import { parseLevelCards } from '../../shared/level-cards';
import fixture from '../../../tests/fixtures/level-cards.json';
import { showDeck } from '../cards/deck';
import { lookOf } from '../cards/looks';
import { paintFace } from '../cards/face';
import { setCardLanguage } from '../cards/words';
import '../cards/cards.css';

declare global {
  interface Window {
    showCards(raw: unknown): Promise<void>;
    paintFaces(raw: unknown): Promise<string[]>;
    __ready?: unknown;
  }
}

const deck = document.getElementById('deck')!;

function faces(raw: unknown): HTMLCanvasElement[] {
  return parseLevelCards(raw).cards.map((c) => paintFace(c, lookOf(c)));
}

window.paintFaces = async (raw) => faces(raw).map((c) => c.toDataURL('image/png'));
window.showCards = async (raw) => {
  showDeck(deck, parseLevelCards(raw));
};

async function start() {
  const query = new URLSearchParams(location.search);
  // The language only for this page: the office's saved one stays as it is.
  await setCardLanguage(query.has('zh') ? 'zh' : 'en', false);
  if (query.has('flat')) {
    const all = faces(fixture);
    for (const c of all) c.style.cssText = 'width: 400px; height: auto';
    deck.replaceChildren(...all);
    window.__ready = { cards: all.length };
  } else {
    await window.showCards(fixture);
    window.__ready = { cards: fixture.cards.length };
  }
}

void start();

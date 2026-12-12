// The level-up cards' page (/cards, server/level-cards.ts): every card in the file as a card you can pick up and
// turn (deck.ts), side by side on a wide screen and one under another on a phone, with the portrait or the figure
// from the boss's figure file in each. It reads both files again every minute and when you come back to it. The
// cards are in the office's language, which the switch in the corner changes (words.ts, switch.ts).
import { CARD_FIGURES, parseCardFigures, type CardFigures } from '../../shared/card-figures';
import { LEVEL_CARDS_DATA, parseLevelCards, type LevelCards } from '../../shared/level-cards';
import { showDeck } from './deck';
import { readPortrait } from './portrait';
import { languageSwitch } from './switch';
import { cardLanguage, LANGUAGE_KEY, savedLanguage, setCardLanguage, type CardLanguage } from './words';
import './cards.css';

const REFRESH_MS = 60_000;
const deck = document.getElementById('deck')!;
/** The cards last read; undefined before the first read, null when it failed. */
let cards: LevelCards | null | undefined;
let figures: CardFigures | undefined;
/** The portraits read so far, by their file's name. One that could not be read is tried again on the next read. */
const portraits = new Map<string, HTMLImageElement>();

/** The figure file, or undefined when it could not be read just now. */
async function readFigures(): Promise<CardFigures | undefined> {
  try {
    const res = await fetch(CARD_FIGURES, { cache: 'no-store' });
    return res.ok ? parseCardFigures(await res.json()) : undefined;
  } catch {
    return undefined;
  }
}

async function readPortraits(read: LevelCards) {
  const names = new Set(read.cards.map((c) => c.portrait).filter((name) => name && !portraits.has(name)));
  await Promise.all(
    [...names].map(async (name) => {
      const image = await readPortrait(name);
      if (image) portraits.set(name, image);
    }),
  );
}

async function load() {
  try {
    const [res, read] = await Promise.all([fetch(LEVEL_CARDS_DATA, { cache: 'no-store' }), readFigures()]);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    // A figure once read stays when a later read fails, so a card never drops back to the office's figure.
    figures = read ?? figures;
    const next = parseLevelCards(await res.json());
    await readPortraits(next);
    cards = next;
  } catch {
    // Cards already up stay as they were when a later read fails.
    cards ??= null;
  }
  showDeck(deck, cards ?? null, figures, portraits);
}

/** Shows the cards in `language`, saving it for the office too when `save`. */
async function choose(language: CardLanguage, save: boolean) {
  if (language === cardLanguage() || !(await setCardLanguage(language, save))) return;
  lightSwitch(language);
  if (cards !== undefined) showDeck(deck, cards, figures, portraits);
}

const lightSwitch = languageSwitch('en', (language) => void choose(language, true));

async function start() {
  // The saved language before the first cards, so they are painted once, in it.
  const saved = savedLanguage();
  if (saved !== 'en' && (await setCardLanguage(saved, false))) lightSwitch(saved);
  await load();
}

void start();
setInterval(() => document.visibilityState === 'visible' && void load(), REFRESH_MS);
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void load());
// The office's language changed on another of its pages.
window.addEventListener('storage', (e) => (e.key === LANGUAGE_KEY || e.key === null) && void choose(savedLanguage(), false));

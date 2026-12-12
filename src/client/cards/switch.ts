// The switch between English and Chinese in the page's top right corner (words.ts): two buttons, EN and 中, their
// letters drawn in squares like the cards'. It shows once the Chinese letters are read, which it needs for its 中.
import { DEPARTURE_MONO } from './fonts/departure-mono';
import { drawText, measure, type Type } from './pixel-type';
import { loadChinese, type CardLanguage } from './words';

/** A square's side on the switch, in CSS pixels. */
const LABEL: Type = { font: DEPARTURE_MONO, p: 2 };
const CHOICES: { language: CardLanguage; text: string; name: string }[] = [
  { language: 'en', text: 'EN', name: 'English' },
  { language: 'zh', text: '中', name: '中文' },
];
const LIT = '#f6f2fc';
const DIM = '#8d86a3';

/** `text` on a canvas just big enough for it, sharp at the screen's own pixels. */
function label(text: string, color: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  const dpr = Math.max(1, Math.round(window.devicePixelRatio || 1));
  const { width } = measure(text, LABEL);
  // Room for the capitals above the line and a square below it, which Chinese reaches down to.
  const above = (DEPARTURE_MONO.cap + 1) * LABEL.p;
  const below = 2 * LABEL.p;
  canvas.width = width * dpr;
  canvas.height = (above + below) * dpr;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${above + below}px`;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);
  drawText(ctx, text, 0, above, LABEL, color);
  return canvas;
}

/** Puts the switch on the page, `current` lit; `choose` is called with the language a press asks for. Returns
 * a function that lights another. */
export function languageSwitch(current: CardLanguage, choose: (language: CardLanguage) => void): (language: CardLanguage) => void {
  const group = document.createElement('div');
  group.className = 'lc-language';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Language 语言');
  const buttons = CHOICES.map(({ language, name }) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-label', name);
    button.addEventListener('click', () => choose(language));
    group.append(button);
    return button;
  });
  const light = (language: CardLanguage) => {
    CHOICES.forEach((choice, i) => {
      const on = choice.language === language;
      buttons[i].setAttribute('aria-pressed', String(on));
      buttons[i].replaceChildren(label(choice.text, on ? LIT : DIM));
    });
  };
  let shown = false;
  void loadChinese()
    .then(() => {
      shown = true;
      light(current);
      document.body.append(group);
    })
    .catch(() => {
      // No Chinese letters to be had: no switch, and the cards stay in English.
    });
  return (language: CardLanguage) => {
    current = language;
    if (shown) light(language);
  };
}

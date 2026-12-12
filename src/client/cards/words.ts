// The words the cards draw themselves, in English and in Chinese, and which of the two the page shows: the
// office's own language setting, which the switch on the page (switch.ts) changes too. With nothing saved the
// cards are in English, the reference card's language. Names, LV, EXP, LEVEL UP and the numbers are the same in
// both. Chinese is drawn in a font of its own (fonts/cjk-pixel-10.ts), read only when it is needed.
import type { LevelCard, LevelCardStatKey } from '../../shared/level-cards';
import { setOtherLetters } from './pixel-type';

export type CardLanguage = 'en' | 'zh';

/** Where the office saves its language in the browser: i18n/index.ts's LANGUAGE_KEY, written out again here so
 * the cards' page does not load the office's dictionaries along with it. */
export const LANGUAGE_KEY = 'agent-office.language';

export interface CardWords {
  notice: string;
  spec: string;
  team: string;
  crew: string;
  tier: string;
  noClass: string;
  stats: Record<LevelCardStatKey, string>;
  noData: string;
  /** How much experience is still to go, already written out, to the level after this one. */
  toLevel: (exp: string, level: number) => string;
  maxLevel: string;
  nextTier: string;
  atLevel: (level: number) => string;
  nightShift: string;
  offline: string;
}

const ENGLISH: CardWords = {
  notice: 'notice',
  spec: 'SPEC',
  team: 'TEAM',
  crew: 'CREW',
  tier: 'TIER',
  noClass: 'No class yet',
  stats: { output: 'OUTPUT', ping: 'PING', uptime: 'UPTIME', memory: 'MEMORY', signal: 'SIGNAL' },
  noData: 'NO DATA YET',
  toLevel: (exp, level) => `${exp} to LV ${level}`,
  maxLevel: 'MAX LEVEL',
  nextTier: 'NEXT TIER',
  atLevel: (level) => `@ LV ${level}`,
  nightShift: 'NIGHT SHIFT',
  offline: 'OFFLINE',
};

const CHINESE: CardWords = {
  notice: '通知',
  spec: '专精',
  team: '团队',
  crew: '小队',
  tier: '位阶',
  noClass: '暂无专精',
  stats: { output: '产出', ping: '延迟', uptime: '在线', memory: '记忆', signal: '信号' },
  noData: '暂无数据',
  toLevel: (exp, level) => `距 LV ${level} 还需 ${exp}`,
  maxLevel: '满级',
  nextTier: '下一阶',
  atLevel: (level) => `LV ${level} 解锁`,
  nightShift: '夜班',
  offline: '离线',
};

/** English until the page sets the saved language (setCardLanguage), once its letters are read. */
let language: CardLanguage = 'en';

/** The language saved in the browser, which another page of the office may have changed: Chinese when the office
 * is set to it, else English. */
export function savedLanguage(): CardLanguage {
  try {
    return localStorage.getItem(LANGUAGE_KEY) === 'zh-CN' ? 'zh' : 'en';
  } catch {
    // Storage can be off: English, the cards' own language.
    return 'en';
  }
}

export const cardLanguage = (): CardLanguage => language;
export const cardWords = (): CardWords => (language === 'zh' ? CHINESE : ENGLISH);

/** The card's own words in the page's language: its own Chinese where it has it, else its English. */
export function cardText(c: LevelCard, key: 'subtitle' | 'tier' | 'nextTier'): string {
  const english = key === 'subtitle' ? c.subtitle : key === 'tier' ? c.tier.name : (c.nextTier?.name ?? '');
  return (language === 'zh' && c.zh[key]) || english;
}

let chinese: Promise<void> | null = null;

/** Reads the Chinese font, once, and sets it aside for the letters the cards' own fonts do not have. A read that
 * fails is tried again the next time. */
export function loadChinese(): Promise<void> {
  chinese ??= import('./fonts/cjk-pixel-10')
    .then(({ CJK_PIXEL_10 }) => setOtherLetters(CJK_PIXEL_10))
    .catch((e: unknown) => {
      chinese = null;
      throw e;
    });
  return chinese;
}

/** Shows the cards in `next` from now on, once its letters are read, and with `save` saves it as the office's
 * language too. False when Chinese could not be read, and the language stays as it was. */
export async function setCardLanguage(next: CardLanguage, save = true): Promise<boolean> {
  if (next === 'zh') {
    try {
      await loadChinese();
    } catch {
      return false;
    }
  }
  language = next;
  document.documentElement.lang = next === 'zh' ? 'zh-CN' : 'en';
  if (!save) return true;
  try {
    localStorage.setItem(LANGUAGE_KEY, next === 'zh' ? 'zh-CN' : 'en');
  } catch {
    // Not saved: the page still shows it until it is closed.
  }
  return true;
}

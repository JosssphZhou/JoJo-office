import chinese from './locales/zh-CN.json';
import english from './locales/en.json';

export interface Dictionary {
  locale: string;
  name: string;
  messages: Readonly<Record<string, string>>;
}

// Vite discovers new dictionaries without a registry edit. Plain Node tests use the shipped defaults.
const modules = import.meta.env
  ? import.meta.glob<Dictionary>('./locales/*.json', { eager: true, import: 'default' })
  : { chinese, english };
const dictionaries = new Map(Object.values(modules).map((d) => [d.locale, d]));
export const languages = [...dictionaries.values()].map(({ locale, name }) => ({ locale, name }));
export const LANGUAGE_KEY = 'agent-office.language';

/** With nothing saved, a browser set to Chinese (`zh`, `zh-TW`, ...) gets Chinese and every other browser gets English. */
export function browserLanguage(browser: string | undefined = typeof navigator === 'undefined' ? undefined : navigator.language): string {
  return /^zh/i.test(browser ?? '') ? 'zh-CN' : 'en';
}

export function readLanguage(browser?: string): string {
  try {
    const saved = localStorage.getItem(LANGUAGE_KEY);
    if (saved && dictionaries.has(saved)) return saved;
  } catch { /* Storage can be disabled; the browser's language still works. */ }
  return browserLanguage(browser);
}

let language = readLanguage();
export const getLanguage = (): string => language;

/** The caller reloads after saving, rebuilding module-level labels and canvas text together. */
export function setLanguage(locale: string): boolean {
  if (!dictionaries.has(locale)) return false;
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(LANGUAGE_KEY, locale);
  } catch { return false; }
  language = locale;
  return true;
}

/** Only authored UI copy enters this lookup; unknown text stays verbatim. */
export function tr(source: string): string {
  const words = dictionaries.get(language)?.messages;
  if (words && Object.hasOwn(words, source)) return words[source];
  return Object.hasOwn(english.messages, source) ? english.messages[source as keyof typeof english.messages] : source;
}

/** A single substitution pass preserves braces, dollar signs and markup inside user content. */
export function trf(source: string, ...values: unknown[]): string {
  return tr(source).replace(/\{(\d+)\}/g, (_, i: string) => String(values[Number(i)] ?? ''));
}

/** Joins sentences into one paragraph the way the language writes it. The last one takes no full stop. */
export function sentences(...parts: (string | false | null | undefined)[]): string {
  return parts.filter((p): p is string => !!p).reduce((all, part) => (all ? trf('{0}. {1}', all, part) : part), '');
}

/** Only generated place labels use this helper, never user task or sign text. */
export function placeLabel(source: string): string {
  const seat = /^(.*), seat (\d+)$/.exec(source);
  if (seat) return trf('{0}, seat {1}', tr(seat[1]), seat[2]);
  const numbered = /^(Desk|Bean bag|Meeting chair) (\d+)$/.exec(source);
  if (numbered) return trf(`${numbered[1]} {0}`, numbered[2]);
  return tr(source);
}

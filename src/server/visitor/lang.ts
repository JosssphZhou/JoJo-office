// The demo's words come in the visitor's language: Chinese for a page set to Chinese, English for
// every other. The page says which in a cookie (client/core/visitor.ts); without one, the browser's
// own Accept-Language decides, the way the page itself picks (client/i18n/index.ts).
import type { IncomingMessage } from 'node:http';
import { VISITOR_LANG_COOKIE } from '../../shared/visitor.js';

export type Lang = 'zh' | 'en';
export const LANGS: readonly Lang[] = ['zh', 'en'];

/** The same words in both languages. */
export interface Words {
  zh: string;
  en: string;
}

export const words = (zh: string, en: string): Words => ({ zh, en });

const cookieOf = (header: string | undefined, name: string): string | undefined => {
  for (const part of (header ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return undefined;
};

/** The language a request's page is in. */
export function langOf(req: Pick<IncomingMessage, 'headers'>): Lang {
  const said = cookieOf(req.headers.cookie, VISITOR_LANG_COOKIE) ?? String(req.headers['accept-language'] ?? '').split(',')[0];
  return /^\s*zh/i.test(said) ? 'zh' : 'en';
}

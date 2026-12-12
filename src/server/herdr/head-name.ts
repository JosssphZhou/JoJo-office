/** Short labels are whole Chinese names; never select a suffix of a long title. */
export const shortHeadName = (s: string | undefined): boolean => !!s && /^[㐀-鿿]{2,6}$/u.test(s);
export const chineseLabel = (s: string | undefined): string | undefined => s && /[㐀-鿿]/u.test(s) ? s.replace(/\s+/gu, ' ').trim() : undefined;

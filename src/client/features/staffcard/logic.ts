import { statusText } from '../../i18n/worker-status';
// The staff card's small decisions, apart from the page: what a status is called and whose card opens next.

export { statusText };
export { shortTitle, titleOf } from '../../shared/worker-title';

/** The next one to open after `lastId`, going round (the first when `lastId` isn't among them). */
export function nextAfter<T extends { id: string }>(list: readonly T[], lastId: string | undefined): T | undefined {
  if (!list.length) return undefined;
  const at = list.findIndex((w) => w.id === lastId);
  return list[(at + 1) % list.length];
}

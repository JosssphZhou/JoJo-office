// The 🔎 search, across chat and the terminals of a floor's workers.
import type { Floor } from '../../floor.js';
import type { SearchResults } from '../../../shared/protocol.js';
import { SEARCH_MAX, SEARCH_MIN, searchKey } from '../../../shared/search.js';
import type { Ctx } from '../../office/context.js';
import { herdrSource } from '../../herdr.js';
import { isHerdr } from '../../herdr/mode.js';
import { maskSecrets } from '../../herdr/secrets.js';
import { send } from '../util.js';
import type { Route } from '../router.js';
import { floorParam } from './files.js';

/** The most chat lines, and lines per worker's terminal, a search answers with. */
const SEARCH_CHAT_HITS = 50;
const SEARCH_TERMINAL_HITS = 25;

/** The 🔎 search: chat lines, and lines of the terminals of every worker on that floor, with the words in them. */
async function search(ctx: Ctx, q: string, floor: Floor | undefined): Promise<SearchResults> {
  q = q.slice(0, SEARCH_MAX);
  const needle = searchKey(q);
  if (needle.length < SEARCH_MIN) return { q, chat: [], terminals: [], more: false };
  const said = ctx.chat.search(needle, SEARCH_CHAT_HITS);
  // Beside herdr the workers are panes, read for the words; a secret is hidden before it is compared, so it can't be found by guessing at it.
  if (isHerdr(ctx.cfg)) {
    const chat = said.hits.map((c) => ({ ...c, text: maskSecrets(c.text) })).filter((c) => searchKey(`${c.name}: ${c.text}`).includes(needle));
    const shown = floor ? await herdrSource(ctx).search(floor, needle) : { hits: [], more: false };
    return { q, chat, terminals: shown.hits, more: said.more || shown.more };
  }
  const shown = floor?.workers.search(needle, SEARCH_TERMINAL_HITS) ?? { hits: [], more: false };
  return { q, chat: said.hits, terminals: shown.hits, more: said.more || shown.more };
}

export const searchRoutes = {
  search: { method: 'GET', path: '/api/search', auth: 'session', async handle(ctx, { res, url }) { send(res, 200, await search(ctx, url.searchParams.get('q') ?? '', floorParam(ctx, url))); } },
} satisfies Record<string, Route>;

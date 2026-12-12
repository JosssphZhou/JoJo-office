// Calling the owl (client/features/owl/summon.ts): everyone else on the caller's floor sees it fly to them.
// Only in an office with the owl (AGENT_OFFICE_OWL=1); the visitor office has no handler for it.
// A call bringing a new reply (client/features/owl/news.ts) is passed on only from the boss's page, and
// one in NEWS_GAP_MS: the boss's other pages, sending for the same reply a moment later, are dropped.
// Sending it home is passed on as that, from whoever it flies by on their page.
import type { OwlClientMsg } from '../../../shared/protocol.js';
import { awaySource } from '../../away/index.js';
import type { Client } from '../../office/client.js';
import { throttle } from '../../office/client.js';
import type { Ctx } from '../../office/context.js';
import { visitorOf } from '../../visitor-rules/policy.js';
import type { HandlerMap } from './types.js';

/** The fewest milliseconds between one person's calls that are passed on. */
const CALL_EVERY_MS = 800;
/** The fewest milliseconds between reply calls from different pages that are passed on. */
const NEWS_GAP_MS = 5000;
/** The last reply call passed on, by office: when, and from whom. */
const lastNews = new WeakMap<Ctx, { at: number; by: string }>();

/** Whether `c` is the boss's page: not a visitor, under the boss's name (their account's, if signed in to one). */
function boss(ctx: Ctx, c: Client): boolean {
  const name = (awaySource(ctx)?.name ?? ctx.features.king).trim();
  const theirs = (c.accountId ? ctx.accounts.get(c.accountId)?.name : c.peer.name)?.trim();
  return !!name && theirs === name && !visitorOf(c);
}

export const owlHandlers = {
  'owl.call'(ctx, c, m) {
    if (!ctx.features.owl) return;
    const news = m.news === true;
    const last = lastNews.get(ctx);
    // Who called it, in the server's log: the way to tell afterwards whose page sent the owl where.
    const who = `${c.peer.name} (${c.id}${c.localObserver ? ', local onlooker' : ''})`;
    if (news && !boss(ctx, c)) return void console.log(`  owl: dropped a reply call from ${who}: not the boss's page`);
    if (news && last && last.by !== c.id && Date.now() - last.at < NEWS_GAP_MS) return void console.log(`  owl: dropped a reply call from ${who}: another page of the boss's sent it`);
    if (!throttle(c, 'owl.call', CALL_EVERY_MS)) return;
    if (news) lastNews.set(ctx, { at: Date.now(), by: c.id });
    console.log(`  owl: ${who} ${m.home === true ? 'sent it home' : news ? 'is brought a reply' : 'called it'}`);
    ctx.toNeighbors(c, m.home === true ? { t: 'peer.owlcall', id: c.id, home: true } : news ? { t: 'peer.owlcall', id: c.id, news: true } : { t: 'peer.owlcall', id: c.id }, true);
  },
} satisfies HandlerMap<OwlClientMsg>;

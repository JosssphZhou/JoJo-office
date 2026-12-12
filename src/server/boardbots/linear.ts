// A project's work in Linear, read only: what is in progress, and what has the today label. Every query
// here is a `query`, never a `mutation` (the key and the way to ask are the whiteboard's: server/linear/).
import type { BotIssue } from '../../shared/boardbots.js';
import type { Post } from '../linear/client.js';
import { SourceError } from './cache.js';

const FIELDS = 'identifier title url updatedAt state { type } labels { nodes { name } }';
const QUERY = `query ProjectWork($name: String!, $doing: IssueFilter, $today: IssueFilter) {
  organization { urlKey }
  projects(first: 1, filter: { name: { eq: $name } }) { nodes { slugId } }
  doing: issues(first: 50, filter: $doing, orderBy: updatedAt) { nodes { ${FIELDS} } }
  today: issues(first: 50, filter: $today, orderBy: updatedAt) { nodes { ${FIELDS} } }
}`;
const OPEN = ['triage', 'backlog', 'unstarted'];

const linearUrl = (u: unknown) => (typeof u === 'string' && /^https:\/\/linear\.app\//.test(u) ? u : '');

export interface Work {
  rows: BotIssue[];
  /** The project's page on linear.app, or the workspace's. */
  page: string;
}

/** The issues of `project` that are in progress or carry the `label` (and are still open). */
export async function loadWork(post: Post, project: string, label: string): Promise<Work> {
  let data: any;
  try {
    data = await post(QUERY, {
      name: project,
      doing: { project: { name: { eq: project } }, state: { type: { eq: 'started' } } },
      today: { project: { name: { eq: project } }, labels: { some: { name: { eq: label } } }, state: { type: { in: OPEN } } },
    });
  } catch (err) {
    throw new SourceError(/\b429\b|rate/i.test((err as Error).message) ? 'rate-limit' : 'failed');
  }
  const seen = new Map<string, BotIssue>();
  for (const n of [...(data?.doing?.nodes ?? []), ...(data?.today?.nodes ?? [])]) {
    const url = linearUrl(n?.url);
    const id = typeof n?.identifier === 'string' ? n.identifier : '';
    if (!url || !id || seen.has(id)) continue;
    const names: string[] = (n.labels?.nodes ?? []).map((l: any) => l?.name);
    seen.set(id, { id, title: String(n.title ?? ''), url, updatedAt: String(n.updatedAt ?? ''), doing: n.state?.type === 'started', today: names.includes(label) });
  }
  // What is on today's list first, then the rest of what is in progress, the latest touched on top of each.
  const rows = [...seen.values()].sort((a, b) => Number(!!b.today) - Number(!!a.today) || b.updatedAt.localeCompare(a.updatedAt));
  const home = `https://linear.app/${data?.organization?.urlKey ?? ''}`;
  const slug = data?.projects?.nodes?.[0]?.slugId;
  return { rows, page: slug ? `${home}/project/${slug}` : home };
}

// Reads from Linear's GraphQL API. Read-only: the office never creates or changes an issue, and every
// query here is a `query`, never a `mutation`.
import type { LinearNode } from '../../shared/linear.js';

const ENDPOINT = 'https://api.linear.app/graphql';

export type Post = (query: string, variables: Record<string, unknown>) => Promise<any>;

/** Posts a query with the key. The key goes in the header only; errors never carry it. */
export function linearPost(key: string, fetchFn: typeof fetch = fetch): Post {
  return async (query, variables) => {
    const res = await fetchFn(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: key },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json().catch(() => ({}))) as { data?: unknown; errors?: { message?: string }[] };
    if (!res.ok || body.errors?.length || !body.data) throw new Error(`Linear ${res.status}: ${body.errors?.[0]?.message ?? 'no data'}`);
    return body.data;
  };
}

const FIELDS = 'identifier title url priority createdAt updatedAt completedAt state { type }';
const OPEN = ['triage', 'backlog', 'unstarted'];

const TODAY_QUERY = `query Today($todo: IssueFilter, $doing: IssueFilter, $done: IssueFilter) {
  organization { urlKey }
  customViews(first: 50) { nodes { name slugId } }
  teams(first: 1) { nodes { key } }
  todo: issues(first: 50, filter: $todo, orderBy: updatedAt) { nodes { ${FIELDS} } }
  doing: issues(first: 50, filter: $doing, orderBy: updatedAt) { nodes { ${FIELDS} } }
  done: issues(first: 50, filter: $done, orderBy: updatedAt) { nodes { ${FIELDS} } }
}`;

const PROJECT_QUERY = `query ProjectBoard($name: String!, $todo: IssueFilter, $doing: IssueFilter, $done: IssueFilter) {
  organization { urlKey }
  projects(first: 1, filter: { name: { eq: $name } }) { nodes { slugId } }
  todo: issues(first: 100, filter: $todo, orderBy: updatedAt) { nodes { ${FIELDS} } }
  doing: issues(first: 50, filter: $doing, orderBy: updatedAt) { nodes { ${FIELDS} } }
  done: issues(first: 50, filter: $done, orderBy: updatedAt) { nodes { ${FIELDS} } }
}`;

const toNode = (n: any): LinearNode => ({
  identifier: String(n.identifier ?? ''),
  title: String(n.title ?? ''),
  url: String(n.url ?? ''),
  stateType: String(n.state?.type ?? ''),
  priority: Number(n.priority ?? 0),
  createdAt: String(n.createdAt ?? ''),
  updatedAt: String(n.updatedAt ?? ''),
  completedAt: n.completedAt ?? null,
});

const nodesOf = (data: any): LinearNode[] => ['todo', 'doing', 'done'].flatMap((k) => (data?.[k]?.nodes ?? []).map(toNode));

export interface Fetched {
  nodes: LinearNode[];
  /** `https://linear.app/<workspace>`, no trailing slash. */
  home: string;
  /** The page a click opens, when Linear named one. */
  page?: string;
}

/** The issues with `label` on them: open and in progress ones, and those closed since `doneSince`. */
export async function fetchToday(post: Post, label: string, view: string, doneSince: number): Promise<Fetched> {
  const has = { labels: { some: { name: { eq: label } } } };
  const data = await post(TODAY_QUERY, {
    todo: { ...has, state: { type: { in: OPEN } } },
    doing: { ...has, state: { type: { eq: 'started' } } },
    done: { ...has, state: { type: { eq: 'completed' } }, completedAt: { gt: new Date(doneSince).toISOString() } },
  });
  const home = `https://linear.app/${data.organization?.urlKey}`;
  const slug = view ? (data.customViews?.nodes ?? []).find((v: any) => v.name === view)?.slugId : undefined;
  const team = data.teams?.nodes?.[0]?.key;
  return { nodes: nodesOf(data), home, page: slug ? `${home}/view/${slug}` : team ? `${home}/team/${team}/active` : home };
}

/** The issues of a Linear project, by its name. */
export async function fetchProject(post: Post, name: string, doneSince: number): Promise<Fetched> {
  const inProject = { project: { name: { eq: name } } };
  const data = await post(PROJECT_QUERY, {
    name,
    todo: { ...inProject, state: { type: { in: OPEN } } },
    doing: { ...inProject, state: { type: { eq: 'started' } } },
    done: { ...inProject, state: { type: { eq: 'completed' } }, completedAt: { gt: new Date(doneSince).toISOString() } },
  });
  const home = `https://linear.app/${data.organization?.urlKey}`;
  const slug = data.projects?.nodes?.[0]?.slugId;
  return { nodes: nodesOf(data), home, page: slug ? `${home}/project/${slug}` : home };
}

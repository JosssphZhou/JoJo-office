// The bookshelf of a herdr floor. The floor's own folder is an empty stand-in (herdr.ts), so its shelf
// is the project's main checkout instead: the folder the project's shared git folder belongs to. The
// shelf reads Markdown and pictures only, and only through that folder (docs.ts); the observer lets
// the three GETs in (policy.ts) and nothing else under /api/.
import { Docs } from '../docs.js';
import type { Floor } from '../floor.js';
import { herdrSource } from '../herdr.js';
import type { Ctx } from '../office/context.js';
import { projectRoot } from './projects.js';

const shelves = new WeakMap<Ctx, Map<string, Docs>>();

/** The shelf of a herdr floor's project; undefined for the lobby and the floor of panes outside any project. */
export function herdrDocs(ctx: Ctx, floor: Floor): Docs | undefined {
  const git = herdrSource(ctx).project(floor.id)?.git;
  const root = git && projectRoot(git);
  if (!root) return undefined;
  let byRoot = shelves.get(ctx);
  if (!byRoot) shelves.set(ctx, (byRoot = new Map()));
  let docs = byRoot.get(root);
  if (!docs) byRoot.set(root, (docs = new Docs(root)));
  return docs;
}

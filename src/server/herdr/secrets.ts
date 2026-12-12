// Hides what looks like a secret in a line of terminal or chat text before the search compares or shows it.

import { SECRET_MASK as MASK } from '../../shared/search.js';

export { MASK };

/** A token with a well-known prefix: the prefix stays, so you can tell what was hidden. */
const TOKENS: RegExp[] = [
  /\b(sk-)[A-Za-z0-9_-]{16,}/g,
  /\b(gh[pousr]_)[A-Za-z0-9]{20,}/g,
  /\b(github_pat_)[A-Za-z0-9_]{20,}/g,
  /\b(xox[abposr]-)[A-Za-z0-9-]{10,}/g,
  /\b(AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\b(AIza)[0-9A-Za-z_-]{30,}/g,
  /\b(eyJ)[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}/g,
  /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{12,}/gi,
  // A password in a URL: scheme://user:password@host
  /(:\/\/[^/\s:@]+:)[^/\s@]{3,}(?=@)/g,
];

/** `NAME=value`, `NAME: value`, `"name": "value"` where the name says it is a secret: the value goes. */
const ASSIGNED = /((?:api[_-]?key|secret|token|passw(?:or)?d|pwd|credential|private[_-]?key)[A-Za-z0-9_.-]*["']?[ \t]*[:=][ \t]*["']?)([^\s"',;]{4,})/gi;

const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g;

/** `text` with every secret-looking value replaced by `••••`. Keeps the number of lines, so a row stays where it was. */
export function maskSecrets(text: string): string {
  let out = text.replace(PRIVATE_KEY, (block) => block.split('\n').map((line, i) => (i === 0 ? line : MASK)).join('\n'));
  for (const re of TOKENS) out = out.replace(re, (_, prefix: string) => `${prefix}${MASK}`);
  return out.replace(ASSIGNED, (_, name: string) => `${name}${MASK}`);
}

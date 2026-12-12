// The loader hook trace-imports.mjs registers: every module a process resolves is written down, one a
// line, as "<what was asked for>\t<what asked for it>\t<what it resolved to>", in the file
// TRACE_IMPORTS names. tests/visitor-isolation.test.ts reads it to see what the visitor server loads.
import { appendFileSync } from 'node:fs';

const file = process.env.TRACE_IMPORTS;

export async function resolve(specifier, context, next) {
  const found = await next(specifier, context);
  if (file) appendFileSync(file, `${specifier}\t${context.parentURL ?? ''}\t${found.url}\n`);
  return found;
}

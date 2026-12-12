// The client bundle: finding it, and serving its files.
import type http from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.glb': 'model/gltf-binary',
};

/** The file types the build compresses (scripts/precompress.mjs); images, audio and fonts are compressed already. */
const COMPRESSED: Record<string, true> = { '.html': true, '.js': true, '.css': true, '.svg': true, '.json': true, '.wasm': true, '.glb': true, '.ico': true };

export function findPublicDir(): string {
  // Two folders up from here, as from server.ts before it: src/ under tsx, dist/server/ once built.
  const here = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const candidates = [path.resolve(here, '../../public'), path.resolve(here, '../../dist/public')];
  for (const c of candidates) if (existsSync(path.join(c, 'index.html'))) return c;
  throw new Error(`Client bundle not found (looked in ${candidates.join(', ')}). Run \`npm run build\`.`);
}

/** Which of `encodings` an Accept-Encoding header allows, in the server's order of preference. */
function accepted(header: string | undefined, encodings: readonly string[]): string | undefined {
  if (!header) return undefined;
  const q = new Map<string, number>();
  for (const part of header.split(',')) {
    const [name, ...params] = part.trim().toLowerCase().split(';');
    const weight = params.map((p) => /^\s*q=([\d.]+)\s*$/.exec(p)?.[1]).find((v) => v !== undefined);
    q.set(name.trim(), weight === undefined ? 1 : Number(weight));
  }
  return encodings.find((e) => (q.get(e) ?? q.get('*') ?? 0) > 0);
}

/** Sends `file`. A `.br` or `.gz` copy made at build time (scripts/precompress.mjs) goes instead when the browser accepts it. */
export function serveFile(res: http.ServerResponse, file: string, cache: boolean, acceptEncoding?: string) {
  const ext = path.extname(file);
  const headers: http.OutgoingHttpHeaders = {
    'content-type': MIME[ext] ?? 'application/octet-stream',
    'cache-control': cache ? 'public, max-age=31536000, immutable' : 'no-store',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'no-referrer',
  };
  let source = file;
  if (COMPRESSED[ext] !== undefined) {
    headers.vary = 'Accept-Encoding';
    const encoding = accepted(acceptEncoding, ['br', 'gzip']);
    const copy = encoding && `${file}${encoding === 'br' ? '.br' : '.gz'}`;
    if (encoding && copy && existsSync(copy)) {
      headers['content-encoding'] = encoding;
      source = copy;
    }
  }
  headers['content-length'] = statSync(source).size;
  res.writeHead(200, headers);
  createReadStream(source).pipe(res);
}

/** A file of the client bundle, or undefined when it's missing, a folder, or outside the bundle. */
export function publicFile(publicDir: string, p: string): string | undefined {
  const file = path.join(publicDir, path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
  return file.startsWith(publicDir + path.sep) && existsSync(file) && statSync(file).isFile() ? file : undefined;
}

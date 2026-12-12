import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
// @ts-expect-error The build script is plain JS, shared with vite.config.ts.
import { precompressDir } from '../scripts/precompress.mjs';
import { serveFile } from '../src/server/http/static.js';

// The client bundle is sent compressed when the browser accepts it (static.ts), from files made at
// build time (scripts/precompress.mjs), so the server never compresses on a request.

const body = 'export const office = "' + 'desk '.repeat(4000) + '";\n';

function bundle() {
  const dir = mkdtempSync(path.join(tmpdir(), 'office-static-'));
  writeFileSync(path.join(dir, 'main.js'), body);
  writeFileSync(path.join(dir, 'tiny.js'), 'x');
  writeFileSync(path.join(dir, 'pic.png'), Buffer.alloc(5000, 7));
  return dir;
}

async function get(file: string, acceptEncoding?: string) {
  const server = http.createServer((req, res) => serveFile(res, file, true, req.headers['accept-encoding']));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as { port: number };
  try {
    return await new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }>((resolve, reject) => {
      http.get({ host: '127.0.0.1', port, headers: acceptEncoding ? { 'accept-encoding': acceptEncoding } : {} }, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
      }).on('error', reject);
    });
  } finally {
    server.close();
  }
}

test('the build writes .br and .gz beside text files that shrink, and leaves images and tiny files alone', async () => {
  const dir = bundle();
  await precompressDir(dir);
  assert.ok(existsSync(path.join(dir, 'main.js.br')));
  assert.ok(existsSync(path.join(dir, 'main.js.gz')));
  assert.equal(brotliDecompressSync(readFileSync(path.join(dir, 'main.js.br'))).toString(), body);
  assert.equal(gunzipSync(readFileSync(path.join(dir, 'main.js.gz'))).toString(), body);
  assert.equal(existsSync(path.join(dir, 'pic.png.br')), false);
  assert.equal(existsSync(path.join(dir, 'tiny.js.br')), false);
});

test('the server picks brotli, then gzip, then the plain file by what the browser accepts', async () => {
  const dir = bundle();
  await precompressDir(dir);
  const file = path.join(dir, 'main.js');

  const br = await get(file, 'gzip, deflate, br');
  assert.equal(br.headers['content-encoding'], 'br');
  assert.equal(br.headers['content-type'], 'text/javascript; charset=utf-8');
  assert.match(String(br.headers.vary), /Accept-Encoding/i);
  assert.ok(Number(br.headers['content-length']) < body.length / 10);
  assert.equal(brotliDecompressSync(br.body).toString(), body);

  const gz = await get(file, 'gzip');
  assert.equal(gz.headers['content-encoding'], 'gzip');
  assert.equal(gunzipSync(gz.body).toString(), body);

  const plain = await get(file);
  assert.equal(plain.headers['content-encoding'], undefined);
  assert.equal(plain.body.toString(), body);
  assert.match(String(plain.headers.vary), /Accept-Encoding/i);

  const refused = await get(file, 'br;q=0, gzip;q=0');
  assert.equal(refused.headers['content-encoding'], undefined);
});

test('a bundle without precompressed files (dev, or a failed build step) is still served plain', async () => {
  const dir = bundle();
  const res = await get(path.join(dir, 'main.js'), 'br, gzip');
  assert.equal(res.status, 200);
  assert.equal(res.headers['content-encoding'], undefined);
  assert.equal(res.body.toString(), body);
});

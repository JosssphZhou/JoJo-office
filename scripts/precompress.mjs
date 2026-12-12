// Writes .br and .gz copies beside the client bundle's compressible files, so the server can send
// them as they are (src/server/http/static.ts). Shared by vite.config.ts and the tests.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { brotliCompress, constants, gzip } from 'node:zlib';
import { promisify } from 'node:util';

const brotli = promisify(brotliCompress);
const gz = promisify(gzip);

const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.svg', '.json', '.wasm', '.glb', '.ico', '.txt', '.map']);
const MIN_BYTES = 1024;

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const file = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(file);
    else yield file;
  }
}

/** Compresses every file of `dir` worth compressing; a copy that isn't smaller than the original isn't kept. */
export async function precompressDir(dir) {
  const jobs = [];
  for await (const file of walk(dir)) {
    const dot = file.lastIndexOf('.');
    if (dot < 0 || !COMPRESSIBLE.has(file.slice(dot))) continue;
    jobs.push(async () => {
      const raw = await readFile(file);
      if (raw.length < MIN_BYTES) return;
      const [br, gzipped] = await Promise.all([
        brotli(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: raw.length } }),
        gz(raw, { level: 9 }),
      ]);
      if (br.length < raw.length) await writeFile(`${file}.br`, br);
      if (gzipped.length < raw.length) await writeFile(`${file}.gz`, gzipped);
    });
  }
  // A few at a time: brotli 11 is slow and the build shouldn't starve the machine.
  const queue = [...jobs];
  await Promise.all(Array.from({ length: 4 }, async () => { for (let job = queue.pop(); job; job = queue.pop()) await job(); }));
}

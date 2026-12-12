// Durable raw frames, including directories made by older versions of the recorder.
import { existsSync, mkdirSync, mkdtempSync, openSync, closeSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function openFrames(directory) {
  const owned = !directory;
  const root = directory ? path.resolve(directory) : mkdtempSync(path.join(os.tmpdir(), 'office-timelapse-'));
  const raw = path.join(root, 'raw');
  mkdirSync(raw, { recursive: true });
  const lock = path.join(root, '.recording.lock');
  const fd = openSync(lock, 'wx');
  closeSync(fd);
  const release = () => unlinkSync(lock);
  try {
    const entries = readdirSync(raw);
    let next = Math.max(0, ...entries.filter((name) => /^\d+\.(jpg|json)$/.test(name)).map((name) => Number(name.split('.')[0]))) + 1;
    if (!Number.isSafeInteger(next)) throw new Error('Frame number exceeds the safe integer range');
    const frames = entries.filter((name) => /^\d+\.jpg$/.test(name)).sort((a, b) => Number(a.split('.')[0]) - Number(b.split('.')[0])).map((name) => {
      const file = path.join(raw, name);
      const metadata = file.replace(/\.jpg$/, '.json');
      const stamp = existsSync(metadata) ? JSON.parse(readFileSync(metadata, 'utf8')) : { at: statSync(file).mtime, working: null, waiting: null };
      const at = new Date(stamp.at);
      if (!Number.isFinite(at.getTime())) throw new Error(`Invalid frame date: ${metadata}`);
      return { ...stamp, file, at };
    });
    return {
      root, raw, owned, frames, release,
      append(image, stamp) {
        const name = String(next++).padStart(5, '0');
        const file = path.join(raw, name + '.jpg');
        // Never overwrite an existing image, even if another program writes into this directory.
        writeFileSync(file, image, { flag: 'wx' });
        const frame = { ...stamp, file };
        frames.push(frame);
        writeFileSync(path.join(raw, name + '.json'), JSON.stringify(stamp) + '\n', { flag: 'wx' });
        return file;
      },
    };
  } catch (error) {
    release();
    throw error;
  }
}

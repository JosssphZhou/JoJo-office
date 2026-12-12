import { mkdirSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

const KEEP_MS = 24 * 3600 * 1000;
const KEEP_FILES = 100;

const starts = (b: Buffer, at: number, text: string) => b.subarray(at, at + text.length).toString('latin1') === text;
const KINDS: Record<string, { ext: string; is(b: Buffer): boolean }> = {
  'image/png': { ext: 'png', is: b => starts(b, 1, 'PNG') },
  'image/jpeg': { ext: 'jpg', is: b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  'image/gif': { ext: 'gif', is: b => starts(b, 0, 'GIF8') },
  'image/webp': { ext: 'webp', is: b => starts(b, 0, 'RIFF') && starts(b, 8, 'WEBP') },
};

/** The file extension for an image of this type, or undefined when what was sent is not what it says it is. */
export const imageExt = (mime: unknown, bytes: Buffer): string | undefined => {
  const kind = typeof mime === 'string' && Object.hasOwn(KINDS, mime) ? KINDS[mime] : undefined;
  return kind && bytes.length > 12 && kind.is(bytes) ? kind.ext : undefined;
};

/** Saves the image under `dir` (the office's own data folder, private to this user) and drops the files that have grown old. */
export function saveImage(dir: string, ext: string, bytes: Buffer): string {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, `${randomUUID()}.${ext}`);
  writeFileSync(file, bytes, { mode: 0o600 });
  try {
    const files = readdirSync(dir).map(name => ({ name, at: statSync(path.join(dir, name)).mtimeMs })).sort((a, b) => b.at - a.at);
    for (const [i, f] of files.entries()) if (i >= KEEP_FILES || Date.now() - f.at > KEEP_MS) unlinkSync(path.join(dir, f.name));
  } catch { /* a file another upload just removed */ }
  return file;
}

/**
 * Pastes a file's path into a pane the way a terminal does when a file is dropped on it: escaped for
 * a shell, inside the bracketed-paste markers. Claude Code and Codex turn a pasted image path into
 * the image itself; the same path typed without the markers stays plain text.
 */
export const pasteFileCommand = (pane: string, file: string): string[] =>
  ['pane', 'send-text', pane, `\x1b[200~${file.replace(/[^A-Za-z0-9_./~-]/g, '\\$&')}\x1b[201~`];

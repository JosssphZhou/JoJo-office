import path from 'node:path';
import type { Client } from '../office/client.js';
import type { LiveTerminalClientMsg } from '../../shared/protocol/live-terminal.js';
import { MAX_IMAGE, IMAGE_CHUNK } from '../../shared/live-image.js';
import { imageExt, pasteFileCommand, saveImage } from '../live-terminal/images.js';

/** Image chunks retain the employee terminal's upload and bracketed file-paste format. */
export class BossImages {
  private uploads = new Map<Client, { mime: string; next: number; bytes: number; chunks: Buffer[] }>();
  constructor(private dir: string) {}
  clear(c: Client) { this.uploads.delete(c); }
  receive(c: Client, msg: Extract<LiveTerminalClientMsg, { t: 'live.image' }>, paste: (data: string) => void): 'type' | 'size' | 'failed' | true | undefined {
    const fail = (why: 'type' | 'size' | 'failed') => { this.clear(c); return why; };
    if (!Number.isInteger(msg.seq) || msg.seq < 0 || typeof msg.last !== 'boolean' || typeof msg.data !== 'string' || msg.data.length > Math.ceil(IMAGE_CHUNK / 3) * 4 + 4) return fail('size');
    if (msg.seq === 0) this.uploads.set(c, { mime: msg.mime, next: 0, bytes: 0, chunks: [] });
    const up = this.uploads.get(c);
    if (!up || up.next !== msg.seq) return fail('failed');
    const chunk = Buffer.from(msg.data, 'base64'); up.next++; up.bytes += chunk.length; up.chunks.push(chunk);
    if (up.bytes > MAX_IMAGE) return fail('size');
    if (!msg.last) return undefined;
    this.clear(c);
    const bytes = Buffer.concat(up.chunks), ext = imageExt(up.mime, bytes);
    if (!ext) return 'type';
    try {
      const file = saveImage(path.join(this.dir, 'herdr', 'pasted-images'), ext, bytes);
      paste(pasteFileCommand('', file)[3]); return true;
    } catch { return 'failed'; }
  }
}

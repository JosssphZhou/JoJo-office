// A bounded mailbox body. Unlike upload readers, leave the socket alive long enough to answer 413.
import type { IncomingMessage } from 'node:http';

export function readLetterBody(req: IncomingMessage, limit: number): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    let refused = false;
    const chunks: Buffer[] = [];
    const cleanup = () => {
      req.off('data', data);
      req.off('end', end);
      req.off('error', fail);
      req.off('aborted', aborted);
    };
    const fail = (err: Error) => { cleanup(); reject(err); };
    // Aborted requests emit an error next; retain that listener until it is consumed.
    const aborted = () => { refused = true; chunks.length = 0; reject(new Error('aborted')); };
    const data = (chunk: Buffer) => {
      if (refused) return;
      size += chunk.length;
      if (size > limit) {
        refused = true;
        chunks.length = 0;
        reject(new Error('too large'));
        // Discard the rest without buffering it; do not destroy before the response is flushed.
        req.resume();
      } else chunks.push(chunk);
    };
    const end = () => { cleanup(); resolve(Buffer.concat(chunks).toString('utf8')); };
    req.on('data', data);
    req.on('end', end);
    req.on('error', fail);
    req.on('aborted', aborted);
  });
}

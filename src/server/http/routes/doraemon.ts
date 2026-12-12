// Courier's replay player over HTTP (see server/doraemon/): which timelapse is newest, and the films
// themselves, with Range so a browser can start playing and jump about before it has all of one.
// Read-only, and not under /api/, which the herdr observer shuts (see herdr/policy.ts).
import { createReadStream, statSync } from 'node:fs';
import { DORAEMON_TIMELAPSE } from '../../../shared/features.js';
import { latestTimelapse, localDate, timelapseDir, timelapsePath } from '../../doraemon/timelapse.js';
import { parseRange } from '../../projector/briefings.js';
import { send } from '../util.js';
import type { Route } from '../router.js';

export const doraemonRoutes = {
  latest: {
    method: 'GET',
    path: DORAEMON_TIMELAPSE.latest,
    auth: 'session',
    handle(_ctx, { res }) {
      const t = latestTimelapse(timelapseDir());
      const today = localDate();
      if (!t) return send(res, 200, { none: true, today });
      send(res, 200, { name: t.name, date: t.date, isToday: t.date === today, today, url: `${DORAEMON_TIMELAPSE.video}${encodeURIComponent(t.name)}?v=${Math.round(t.mtimeMs)}` });
    },
  },
  video: {
    prefix: DORAEMON_TIMELAPSE.video,
    auth: 'session',
    handle(_ctx, { req, res, path: p }) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Method not allowed' }, { allow: 'GET, HEAD' });
      const file = timelapsePath(p.slice(DORAEMON_TIMELAPSE.video.length), timelapseDir());
      if (!file) return send(res, 404, { error: 'No such film' });
      let size: number;
      try {
        size = statSync(file).size;
      } catch {
        return send(res, 404, { error: 'No such film' });
      }
      const headers = { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'same-origin' };
      const ask = parseRange(req.headers.range, size);
      if (ask.kind === 'bad') return void res.writeHead(416, { ...headers, 'content-range': `bytes */${size}` }).end();
      const [status, start, end] = ask.kind === 'span' ? [206, ask.start, ask.end] : [200, 0, size - 1];
      res.writeHead(status, { ...headers, 'content-length': String(size === 0 ? 0 : end - start + 1), ...(status === 206 ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}) });
      if (req.method === 'HEAD' || size === 0) return void res.end();
      const stream = createReadStream(file, { start, end });
      stream.on('error', () => res.destroy());
      res.on('close', () => stream.destroy());
      stream.pipe(res);
    },
  },
} satisfies Record<string, Route>;

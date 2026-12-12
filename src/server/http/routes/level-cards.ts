// The level-up cards' page and what it reads (server/level-cards.ts), the cards, the figure in their windows and
// the cards' portraits, for the boss alone: anyone else, signed in or not, gets a 403 and no cards.
import path from 'node:path';
import { CARD_FIGURES } from '../../../shared/card-figures.js';
import { LEVEL_CARD_PHOTOS, LEVEL_CARDS_DATA, LEVEL_CARDS_PAGE } from '../../../shared/level-cards.js';
import { cardFiguresFile, cardPhotosDir, levelCardsFile, levelCardsOwner, readCardFigures, readCardPhoto, readLevelCards } from '../../level-cards.js';
import { serveFile } from '../static.js';
import { send } from '../util.js';
import type { Route } from '../router.js';

const REFUSED = { error: 'Owner only' };

export const levelCardRoutes = {
  page: {
    method: 'GET',
    path: [LEVEL_CARDS_PAGE, `${LEVEL_CARDS_PAGE}.html`],
    auth: 'session',
    handle(ctx, { req, res, session }) {
      if (!levelCardsOwner(ctx, req, session)) return send(res, 403, REFUSED);
      serveFile(res, path.join(ctx.publicDir, 'cards.html'), false, req.headers['accept-encoding']);
    },
  },
  data: {
    method: 'GET',
    path: LEVEL_CARDS_DATA,
    auth: 'session',
    async handle(ctx, { req, res, session }) {
      if (!levelCardsOwner(ctx, req, session)) return send(res, 403, REFUSED);
      send(res, 200, await readLevelCards(levelCardsFile(ctx)));
    },
  },
  figures: {
    method: 'GET',
    path: CARD_FIGURES,
    auth: 'session',
    async handle(ctx, { req, res, session }) {
      if (!levelCardsOwner(ctx, req, session)) return send(res, 403, REFUSED);
      send(res, 200, await readCardFigures(cardFiguresFile(ctx)));
    },
  },
  /** A portrait by its file's name, the rest of the path: a 404 for any name that is not a portrait's. */
  photos: {
    method: 'GET',
    prefix: LEVEL_CARD_PHOTOS,
    auth: 'session',
    async handle(ctx, { req, res, session, path: p }) {
      if (!levelCardsOwner(ctx, req, session)) return send(res, 403, REFUSED);
      const png = await readCardPhoto(cardPhotosDir(ctx), p.slice(LEVEL_CARD_PHOTOS.length));
      if (!png) return send(res, 404, { error: 'Not found' });
      res.writeHead(200, { 'content-type': 'image/png', 'content-length': png.length, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      res.end(png);
    },
  },
} satisfies Record<string, Route>;

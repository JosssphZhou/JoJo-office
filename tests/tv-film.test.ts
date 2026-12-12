// What E does at the office TV and on the couch facing it (client/features/tv/logic.ts): a shared screen
// wins the TV; in the lobby with the explainer films on, the newest film plays when nobody is sharing; with
// no film, or on any other floor, E shares your screen as it did before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { couchAction, tvAction } from '../src/client/features/tv/logic.js';

const lobby = { sharing: false, films: true, film: true, playing: false };

test('a shared screen wins the TV, film or no film, at the TV and on the couch', () => {
  for (const films of [true, false])
    for (const film of [true, false])
      for (const playing of [true, false]) {
        const s = { sharing: true, films, film, playing };
        assert.deepEqual(tvAction(s), { action: 'watch-share', noFilm: false });
        assert.deepEqual(couchAction(s), { action: 'watch-share', noFilm: false });
      }
});

test('in the lobby with nobody sharing, E puts the film on the TV and E again watches it full screen; the couch goes straight to full screen', () => {
  assert.deepEqual(tvAction(lobby), { action: 'play-film', noFilm: false });
  assert.deepEqual(tvAction({ ...lobby, playing: true }), { action: 'watch-film', noFilm: false });
  assert.deepEqual(couchAction(lobby), { action: 'watch-film', noFilm: false });
  assert.deepEqual(couchAction({ ...lobby, playing: true }), { action: 'watch-film', noFilm: false });
});

test('with no film the TV says there is none and E still shares your screen; off the lobby the TV is as it was', () => {
  assert.deepEqual(tvAction({ ...lobby, film: false }), { action: 'share', noFilm: true });
  assert.deepEqual(couchAction({ ...lobby, film: false }), { action: 'share', noFilm: true });
  assert.deepEqual(tvAction({ ...lobby, films: false }), { action: 'share', noFilm: false });
  assert.deepEqual(couchAction({ ...lobby, films: false }), { action: 'share', noFilm: false });
});

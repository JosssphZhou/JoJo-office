// What E does at the office TV, and on the couch facing it: pure, so the order of who wins the TV can be
// tested without a page. A shared screen always wins. In the lobby, while the explainer films are on
// (the projector's, shared/features.ts), the TV plays the newest one when nobody is sharing; anywhere
// else, or with no film yet, E shares your screen as it always has.

/** The lobby: the one floor whose TV plays the explainer films. */
export const FILM_FLOOR = 'herdr-all';

export interface TvState {
  /** Someone's screen (yours too) is shared on this floor. */
  sharing: boolean;
  /** The TV can play films here: the lobby, with the explainer films on. */
  films: boolean;
  /** There's a film to play (the server named one). */
  film: boolean;
  /** The film is up on the TV now. */
  playing: boolean;
}

/** Watch the shared screen full screen, put the film on the TV, watch the film full screen with sound, or share your screen. */
export type TvAction = 'watch-share' | 'play-film' | 'watch-film' | 'share';

/** E at the TV: the share before anything; then the film, a press to put it on and another to watch it full screen. */
export function tvAction(s: TvState): { action: TvAction; noFilm: boolean } {
  if (s.sharing) return { action: 'watch-share', noFilm: false };
  if (!s.films) return { action: 'share', noFilm: false };
  if (!s.film) return { action: 'share', noFilm: true };
  return { action: s.playing ? 'watch-film' : 'play-film', noFilm: false };
}

/** E on the couch: the share before anything; then the film, straight to full screen with sound. */
export function couchAction(s: TvState): { action: TvAction; noFilm: boolean } {
  const at = tvAction(s);
  return at.action === 'play-film' ? { action: 'watch-film', noFilm: false } : at;
}

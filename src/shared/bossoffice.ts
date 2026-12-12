// The computer on the boss's desk in the loft (client/features/bossoffice/, server/bossoffice/) opens the Balatro
// installed on the Mac the office runs on. Pure code both sides use.

/** The one request that starts the game: POST, no body. The server answers it by running `open -a Balatro` and nothing else. */
export const BALATRO_PATH = '/boss/balatro';

/**
 * The browser build of the game, if it has been made on this Mac (scripts/balatro-web/): `STATUS` says whether it
 * is there, and everything under `PREFIX` is its files. The monitor plays it in an overlay on the office page.
 */
export const BALATRO_WEB = { status: '/boss/balatro-web/status', prefix: '/boss/balatro-web/' } as const;

/** What the server says about a launch. */
export interface BalatroReply {
  ok: boolean;
  /** The game was already open, so it was only brought to the front. */
  wasRunning?: boolean;
  /** Why it did not start: the game is not installed here, this is not a Mac, or `open` failed. */
  error?: 'missing' | 'unsupported' | 'failed';
}

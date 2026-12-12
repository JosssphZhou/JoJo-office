/**
 * The eight pings, in wheel order (top, then clockwise, as PING_KINDS): what each is called, its colour,
 * and the names of the original files for it (prepared separately on this computer, not shipped), which `/ping-assets/` serves when the office was started
 * with them (see shared/features.ts). Pure data, so the tests can load it.
 */
import { PING_KINDS, type PingKind } from '../../../shared/ping';

export interface PingLook {
  /** What it's called, as tr() takes it. */
  label: string;
  /** The ring, the glow and the ground under it. */
  color: string;
  /** The original file for the wheel, without ".png". */
  icon: string;
  /** The original files drawn where it lands; two are All In's clashing halves. */
  art: readonly string[];
  /** The original sound, without ".wav". */
  sound: string;
}

// Colours from styles/palette.css (--game-berry, --game-leaf, --game-sky, --game-sun, --game-grape), which an <img> can't read.
export const PING_LOOK: Readonly<Record<PingKind, PingLook>> = {
  danger: { label: 'Danger', color: '#e2414e', icon: 'pingwheel_retreatrender', art: ['pingwheel_retreatrender'], sound: 'SRP_12' },
  push: { label: 'Push', color: '#74c447', icon: 'push', art: ['pingwheel_pushrender'], sound: 'SRP_9' },
  onmyway: { label: 'On my way', color: '#5cb8ea', icon: 'omw', art: ['omw'], sound: 'OnMyWay' },
  allin: { label: 'All in', color: '#ffb02e', icon: 'all_in', art: ['pingwheel_allin_render_01', 'pingwheel_allin_render_02'], sound: 'SRP_4' },
  assist: { label: 'Assist me', color: '#9a7be0', icon: 'assist_me', art: ['assist_me'], sound: 'ComeHere' },
  vision: { label: 'Need vision', color: '#3fcf9a', icon: 'need_vision', art: ['need_vision'], sound: 'SRP_7' },
  missing: { label: 'Enemy missing', color: '#ffc93c', icon: 'enemy_missing', art: ['enemy_missing'], sound: 'MIA' },
  enemyvision: { label: 'Enemy vision', color: '#c93a46', icon: 'enemy_vision', art: ['pingwheel_enemyvisionrender'], sound: 'AreaIsWarded' },
};

/** The original sound for the wheel moving onto another slice, and its picture in the middle of the wheel. */
export const ORIGINAL_TICK = 'button';
export const ORIGINAL_CENTER = 'generic_ping';

/** Where the office serves the original files from, when it has them. */
export const originalImage = (name: string) => `/ping-assets/${name}.png`;
export const originalSound = (name: string) => `/ping-assets/${name}.wav`;

/** The ping on slice `i` of the wheel (0 is the top one), or null for the middle. */
export const kindOfSlice = (i: number): PingKind | null => PING_KINDS[i] ?? null;

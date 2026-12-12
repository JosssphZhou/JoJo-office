// Portrait: a window taller than it is wide (the Mac client dragged into a strip, a page sized for a phone-shaped
// recording). Square or wider, nothing here changes anything. Narrower than square the framing eases in, all of it
// by 9:16, so dragging the window across never makes the camera jump; the orbit you've set is never changed.

/** The aspect (width over height) at which the portrait framing is all the way in. */
const FULL = 9 / 16;
/** At 9:16 the third-person camera is this much of its distance away, never nearer than NEAREST m. */
const NEARER = 0.72;
const NEAREST = 2.5;
/** At 9:16 it looks down this much steeper (radians), and at a point this far out in front of you (m). */
const STEEPER = 0.16;
const AHEAD = 0.8;
/**
 * The least the view takes in across (degrees). First person keeps the 55 a square window has; third person
 * settles for 45, so you aren't too small in it, with the height of the lens growing to make room.
 */
const ACROSS = { first: 55, third: 45 };

export const isPortrait = (aspect: number): boolean => aspect > 0 && aspect < 1;

/** How far into portrait a window of `aspect` is: 0 square or wider, 1 at 9:16 or narrower. */
export const portraitness = (aspect: number): number => (isPortrait(aspect) ? Math.min(1, (1 - aspect) / (1 - FULL)) : 0);

/**
 * The third-person orbit to draw from, for the stored `distance` and `pitch`: nearer, a little steeper, and aimed
 * `ahead` m out in front of you, so whoever you face has room in the frame, beyond you or between you and the camera.
 */
export function portraitOrbit(aspect: number, distance: number, pitch: number): { distance: number; pitch: number; ahead: number } {
  const k = portraitness(aspect);
  if (!k) return { distance, pitch, ahead: 0 };
  const near = Math.min(distance, Math.max(NEAREST, distance * NEARER));
  return { distance: distance + (near - distance) * k, pitch: Math.min(1.3, pitch + STEEPER * k), ahead: AHEAD * k };
}

/** The lens (vertical degrees, as `fov` is) for a window of `aspect`: tall enough that it still takes in ACROSS across. */
export function portraitFov(fov: number, aspect: number, first: boolean): number {
  if (!isPortrait(aspect)) return fov;
  const across = Math.min(fov, first ? ACROSS.first : ACROSS.third);
  return Math.max(fov, (2 * Math.atan(Math.tan((across * Math.PI) / 360) / aspect) * 180) / Math.PI);
}

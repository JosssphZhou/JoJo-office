/**
 * Hiring, as the 3D office and the 2D view (/lite) both do it. No three.js here: the 2D view imports it.
 */
import { store } from '../state';

/** Observer floors display existing panes; empty seats cannot start employees. */
export const observerFloor = (): boolean => store.floors.find(f => f.id === store.floor)?.addedBy === 'herdr';

/**
 * Whether the office is the herdr observer at all. Unlike observerFloor it stays true on the roof and in the
 * garage, which aren't entries in `store.floors`: what the observer refuses is refused on every level.
 */
export const observing = (): boolean => store.floors.some(f => f.addedBy === 'herdr');

/** The building's other projects a new worker can work in too, each in a worktree of its own (see WorkerInfo.repos). */
export function repoChoices(): { id: string; name: string }[] {
  return store.floors.filter((f) => f.id !== store.floor && f.branch && !f.cloning).map((f) => ({ id: f.id, name: f.name }));
}

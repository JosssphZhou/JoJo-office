/** Personal graphics preference; never sent to the office server. */
export type Quality = 'low' | 'medium' | 'high';
export const QUALITY_KEY = 'agent-office.quality';
export function readQuality(): Quality | undefined {
  try {
    const value = localStorage.getItem(QUALITY_KEY);
    if (value === 'low' || value === 'medium' || value === 'high') return value;
  } catch { /* Blocked storage keeps the default. */ }
}
export function saveQuality(value: Quality): boolean {
  try { localStorage.setItem(QUALITY_KEY, value); return true; }
  catch { return false; }
}
/** Forgets the choice: the tier is picked automatically again. */
export function clearQuality(): boolean {
  try { localStorage.removeItem(QUALITY_KEY); return true; }
  catch { return false; }
}

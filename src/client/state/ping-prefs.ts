/**
 * Your own ping settings, kept in this browser: how loud they are, and whether you see them at all.
 * With pings off you don't see or hear anyone's, and ⌥ and a drag don't send one.
 */
export interface PingPrefs {
  /** 0–100. */
  volume: number;
  show: boolean;
}

const KEY = 'agent-office.ping';
export const PING_DEFAULTS: PingPrefs = { volume: 70, show: true };

let prefs: PingPrefs | null = null;

function read(): PingPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<PingPrefs> | null;
    const volume = Number(raw?.volume);
    return {
      volume: Number.isFinite(volume) ? Math.max(0, Math.min(100, Math.round(volume))) : PING_DEFAULTS.volume,
      show: typeof raw?.show === 'boolean' ? raw.show : PING_DEFAULTS.show,
    };
  } catch {
    // storage blocked, or something else in it: the defaults
    return { ...PING_DEFAULTS };
  }
}

export function pingPrefs(): PingPrefs {
  return (prefs ??= read());
}

export function setPingPrefs(some: Partial<PingPrefs>): PingPrefs {
  prefs = { ...pingPrefs(), ...some };
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // storage blocked: it lasts for this visit
  }
  return prefs;
}

import { OFFLINE_ROBOT, type RobotState, type WakeState } from '../../shared/robot.js';
import { fetchRobot, readBounded } from './transport.js';

const record = (v: unknown): Record<string, unknown> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
const WAKE = new Set<WakeState>(['listening', 'awake', 'sleeping', 'idle']);

/** Pick primitives individually: even unknown fields inside the four permitted sections stay on the gateway. */
export function robotStatus(raw: unknown): RobotState {
  const r = record(raw), device = record(r.device), gemini = record(r.gemini), wake = record(r.wake_gate), audio = record(r.audio);
  const battery = device.battery_pct;
  const wakeState = typeof wake.state === 'string' ? wake.state.toLowerCase() : 'unknown';
  const normalized = wakeState === 'dormant' ? 'sleeping' : wakeState;
  return {
    gateway: true,
    device: { connected: device.connected === true, ...(typeof battery === 'number' && Number.isFinite(battery) && battery >= 0 && battery <= 100 ? { batteryPct: battery } : {}) },
    gemini: { connected: gemini.connected === true },
    wake_gate: { state: WAKE.has(normalized as WakeState) ? normalized as WakeState : 'unknown' },
    audio: { tts_active: audio.tts_active === true },
  };
}

export class RobotStatus {
  private at = 0;
  private value = OFFLINE_ROBOT;
  private pending?: Promise<RobotState>;
  constructor(private url: string | undefined) {}
  async get(force = false): Promise<RobotState> {
    if (!force && Date.now() - this.at < 3000) return this.value;
    return this.pending ??= this.look().finally(() => { this.pending = undefined; });
  }
  private async look(): Promise<RobotState> {
    try {
      const response = await fetchRobot(this.url, {}, 5000);
      this.value = robotStatus(JSON.parse(await readBounded(response, 1024 * 1024)));
    } catch { this.value = OFFLINE_ROBOT; }
    this.at = Date.now();
    return this.value;
  }
}

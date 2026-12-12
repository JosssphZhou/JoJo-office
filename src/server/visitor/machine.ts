// The wall monitor's numbers in the visitor office: made up, so nothing about the machine it runs on
// is shown. The real office measures its own (server/machine.ts).
import type { MachineState } from '../../shared/protocol.js';

const GIB = 1024 ** 3;
const SAMPLE_MS = 5000;
const SAMPLES = 60;

/** A load that rises and falls slowly, with a faster ripple on top: between 0 and 1 at time `t` (ms). */
const wave = (t: number, slow: number, fast: number) => 0.5 + 0.32 * Math.sin(t / slow) + 0.14 * Math.sin(t / fast);

const cpuAt = (t: number) => Math.round(18 + 52 * wave(t, 97_000, 11_000));
const memAt = (t: number) => Math.round(46 + 22 * wave(t + 40_000, 240_000, 31_000));

export function machineState(now: number): MachineState {
  const history: [number, number][] = [];
  for (let i = SAMPLES - 1; i >= 0; i--) history.push([cpuAt(now - i * SAMPLE_MS), memAt(now - i * SAMPLE_MS)]);
  return { cpu: cpuAt(now), cores: 8, memUsed: Math.round((memAt(now) / 100) * 16 * GIB), memTotal: 16 * GIB, history, workers: 16 };
}

export const MACHINE_EVERY_MS = SAMPLE_MS;

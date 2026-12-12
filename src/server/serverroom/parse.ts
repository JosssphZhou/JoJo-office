// Reading what the Windows box printed (see probe.ts): the card from `nvidia-smi`, the services from
// `systemctl --user is-active`. Both go through one ssh, with a marker line between and after them,
// because ssh also prints banners of its own (WSL's, in UTF-16) that we have to walk around.

import { OFFLINE_ROOM, ROOM_SERVICES, type RoomGpu, type ServerRoomState, type ServiceState } from '../../shared/serverroom.js';

/** The marker lines the remote script prints; nothing else it prints looks like these. */
export const MARK_GPU = '@@gpu';
export const MARK_UNITS = '@@units';
export const MARK_END = '@@end';

/** One line of `nvidia-smi --query-gpu=utilization.gpu,memory.used,memory.total --format=csv,noheader,nounits`. */
const GPU_LINE = /^\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*$/;
const UNIT_STATES: readonly ServiceState[] = ['active', 'inactive', 'failed', 'activating', 'deactivating'];

/** The first card in `lines` (the box has one), or null when none of them is a reading. */
export function parseGpu(lines: readonly string[]): RoomGpu | null {
  for (const line of lines) {
    const m = GPU_LINE.exec(line);
    if (m) return { util: Math.min(100, Number(m[1])), memUsed: Number(m[2]), memTotal: Number(m[3]) };
  }
  return null;
}

/** `systemctl is-active` prints one state per unit, in the order asked; a unit it can't say anything of is `unknown`. */
export function parseUnits(lines: readonly string[]): ServerRoomState['services'] {
  const states = lines.map((l) => l.trim()).filter((l) => l);
  const at = (i: number): ServiceState => ((UNIT_STATES as readonly string[]).includes(states[i]) ? (states[i] as ServiceState) : 'unknown');
  return { tts: at(0), asr: at(1) };
}

/**
 * What the remote script printed, as the room's state at `at`. Output without the closing marker means the
 * script didn't run to the end (ssh dropped, or the box is down), which is offline whatever else it printed.
 */
export function parseProbe(stdout: string, at: number): ServerRoomState {
  const lines = stdout.split(/\r?\n/);
  const gpuAt = lines.indexOf(MARK_GPU);
  const unitsAt = lines.indexOf(MARK_UNITS);
  const endAt = lines.indexOf(MARK_END);
  if (gpuAt < 0 || unitsAt < gpuAt || endAt < unitsAt) return { ...OFFLINE_ROOM, at };
  return { online: true, at, gpu: parseGpu(lines.slice(gpuAt + 1, unitsAt)), services: parseUnits(lines.slice(unitsAt + 1, endAt)) };
}

/**
 * What runs on the Windows box. The card's tool isn't on PATH over ssh (WSL keeps it in /usr/lib/wsl/lib),
 * and `is-active` exits non-zero for a stopped unit, so the script ends with `exit 0` and the exit code is
 * left to mean the ssh itself. It only reads: nothing is started, stopped or changed.
 */
export const REMOTE_SCRIPT = [
  'PATH="$PATH:/usr/lib/wsl/lib"',
  `echo ${MARK_GPU}`,
  'nvidia-smi --query-gpu=utilization.gpu,memory.used,memory.total --format=csv,noheader,nounits 2>/dev/null',
  `echo ${MARK_UNITS}`,
  `systemctl --user is-active ${ROOM_SERVICES.map((s) => s.unit).join(' ')} 2>/dev/null`,
  `echo ${MARK_END}`,
  'exit 0',
].join('; ');

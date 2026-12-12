// The Windows machine room (server/serverroom/, client/features/serverroom/): the state of the
// Windows box's graphics card and of the two services that run narration on it, and what the
// racks' lights make of it. Pure code both sides use.

import { FLOOR } from './layout.js';

/** The floor the machine room stands on: floor one of the herdr office, 「全部 agent」. */
export const SERVER_ROOM_FLOOR = 'herdr-all';

/**
 * Where the machine room stands: the middle of its row of racks, which way they face (`rotY`, 0 = +z),
 * and how the row is made. It backs onto the west wall in the 3 m between the first two windows, under
 * the machine's load monitor, facing the long table's head, with its sign on the wall over it. A rope on
 * two posts runs across in front, `front` out from the racks' middle: the floor up to it is kept clear.
 */
export const SERVER_ROOM = { x: FLOOR.minX + 0.46, z: -6, rotY: Math.PI / 2, racks: 4, rackW: 0.7, rackH: 2.0, rackD: 0.92, gap: 0.05, front: 2.14 } as const;

/** The floor the racks take up, out to the rope in front of them. */
export function serverRoomBox(): { minX: number; maxX: number; minZ: number; maxZ: number } {
  const { x, z, rotY, racks, rackW, rackD, gap, front } = SERVER_ROOM;
  const half = (racks * (rackW + gap)) / 2;
  const fx = Math.round(Math.sin(rotY));
  const fz = Math.round(Math.cos(rotY));
  // From the racks' backs to the rope, across the row's width.
  const xs = [x - fx * rackD / 2 - fz * half, x + fx * front + fz * half, x - fx * rackD / 2 + fz * half, x + fx * front - fz * half];
  const zs = [z - fz * rackD / 2 + fx * half, z + fz * front - fx * half, z - fz * rackD / 2 - fx * half, z + fz * front + fx * half];
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
}

/** The systemd user services on the Windows box that the room has a lamp for, and what each lamp says. */
export const ROOM_SERVICES = [
  { unit: 'narration-tts', key: 'tts', label: '语音合成' },
  { unit: 'narration-asr', key: 'asr', label: '转写' },
] as const;

export type RoomServiceKey = (typeof ROOM_SERVICES)[number]['key'];

/** What `systemctl --user is-active` printed, or `unknown` when it printed nothing we know. */
export type ServiceState = 'active' | 'inactive' | 'failed' | 'activating' | 'deactivating' | 'unknown';

export interface RoomGpu {
  /** Percent of the time the card was busy, 0 to 100. */
  util: number;
  /** Video memory in use and in all, in MiB. */
  memUsed: number;
  memTotal: number;
}

/** What the office knows about the Windows box, as of `at`. */
export interface ServerRoomState {
  /** Whether the last look got an answer over ssh. False means the box (or the way to it) is down. */
  online: boolean;
  /** When the last look finished (ms since the epoch); 0 before the first one. */
  at: number;
  /** The card, or null while offline or when `nvidia-smi` printed nothing we could read. */
  gpu: RoomGpu | null;
  /** Each service's state; all `unknown` while offline. */
  services: Record<RoomServiceKey, ServiceState>;
}

export const OFFLINE_ROOM: ServerRoomState = { online: false, at: 0, gpu: null, services: { tts: 'unknown', asr: 'unknown' } };

/** How old a look may be before the page stops believing it and shows the room as offline (ms). */
export const ROOM_STALE_MS = 100_000;

/** How hard the card is working. `off` is no reading. */
export type GpuLevel = 'off' | 'idle' | 'busy' | 'heavy';

export const gpuLevel = (gpu: RoomGpu | null): GpuLevel => (!gpu ? 'off' : gpu.util < 10 ? 'idle' : gpu.util < 60 ? 'busy' : 'heavy');

/** A lamp's color: `off` is dark. A service is `up`, `down` (red) or `unknown`. */
export type LampState = 'up' | 'down' | 'unknown';

export interface RoomLights {
  online: boolean;
  gpu: GpuLevel;
  /** How many of the 8 segments of the card's two meters are lit. */
  utilSegments: number;
  memSegments: number;
  tts: LampState;
  asr: LampState;
  /** The line the sign shows for the card, e.g. `98%  11.0 / 11.9 GB`. */
  gpuText: string;
}

const SEGMENTS = 8;
const segments = (fraction: number) => (fraction <= 0 ? 0 : Math.max(1, Math.min(SEGMENTS, Math.round(fraction * SEGMENTS))));
const gb = (mib: number) => (mib / 1024).toFixed(1);

/** What the racks' lights show for `state`, looked at `now` (a look older than ROOM_STALE_MS counts as no look). */
export function roomLights(state: ServerRoomState, now: number): RoomLights {
  const fresh = state.online && now - state.at <= ROOM_STALE_MS;
  const gpu = fresh ? state.gpu : null;
  const lamp = (s: ServiceState): LampState => (!fresh || s === 'unknown' ? 'unknown' : s === 'active' || s === 'activating' ? 'up' : 'down');
  return {
    online: fresh,
    gpu: gpuLevel(gpu),
    utilSegments: gpu ? segments(gpu.util / 100) : 0,
    memSegments: gpu && gpu.memTotal > 0 ? segments(gpu.memUsed / gpu.memTotal) : 0,
    tts: lamp(state.services.tts),
    asr: lamp(state.services.asr),
    gpuText: gpu ? `${Math.round(gpu.util)}%  ${gb(gpu.memUsed)} / ${gb(gpu.memTotal)} GB` : fresh ? '显卡无读数' : '离线',
  };
}

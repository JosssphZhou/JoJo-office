/** Private robot corner. No transcript, tool history, bot name or upstream address is part of its wire data. */
export const ROBOT_PATH = { status: '/robot/status', send: '/robot/send', say: '/robot/say' } as const;
/**
 * The robot's desk in the lobby, by the window north of the machine room's racks, its long side along the west
 * wall. `width` is how far it runs along x and `depth` along z as it stands, `deskY` is its top, and `rotY` is
 * the way the robot on it faces (0 = +z): east, into the room. Only the robot turns; the desk's box doesn't.
 */
export const ROBOT = { x: -16.55, z: -8.5, rotY: Math.PI / 2, floor: 'herdr-all', width: 1.1, depth: 1.5, deskY: 0.79 } as const;
export const MAX_ROBOT_TEXT = 2000;
export const MAX_ROBOT_REPLY = 32000;
export type WakeState = 'listening' | 'awake' | 'sleeping' | 'idle' | 'unknown';
export interface RobotState {
  gateway: boolean;
  device: { connected: boolean; batteryPct?: number };
  gemini: { connected: boolean };
  wake_gate: { state: WakeState };
  audio: { tts_active: boolean };
}
export const OFFLINE_ROBOT: RobotState = { gateway: false, device: { connected: false }, gemini: { connected: false }, wake_gate: { state: 'unknown' }, audio: { tts_active: false } };
export type RobotError = 'refused' | 'empty' | 'long' | 'offline' | 'unavailable' | 'failed' | 'busy' | 'expired';
export interface RobotReply { ok: boolean; error?: RobotError; text?: string; replyId?: string }
export const cleanRobotText = (v: unknown): string => typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim() : '';

import { PING_KINDS, type PingKind, type PingTarget } from '../ping.js';
import { isDrink } from '../rooftop.js';
import { isBarGame } from '../bargames.js';
import { sanitizeLook, lookFromSeed } from '../avatar.js';
import type { PeerInfo } from '../protocol.js';
import { SOCIAL_COMMANDS, SOCIAL_EVENTS, type SocialCommand, type SocialEvent } from './protocol.js';
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const string = (v: unknown, max: number) => (typeof v === 'string' && v.length <= max ? v : undefined);
/** IDs are opaque, bounded wire identifiers, never filesystem paths. */
export const wireId = (v: unknown): v is string => typeof v === 'string' && /^[\w:.-]{1,128}$/.test(v);
export function cleanPeer(value: unknown): PeerInfo | undefined {
  if (!object(value) || !wireId(value.id) || !string(value.name, 24)) return;
  if (
    !['x', 'y', 'z', 'rotY'].every(
      (k) => typeof value[k] === 'number' && Number.isFinite(value[k]) && Math.abs(value[k] as number) < 100000,
    )
  )
    return;
  if (value.floor !== undefined && value.floor !== '@roof' && !wireId(value.floor)) return;
  return {
    id: value.id,
    name: value.name as string,
    color: typeof value.color === 'string' && /^#[a-f0-9]{6}$/i.test(value.color) ? value.color : '#4f86f7',
    look: sanitizeLook(value.look, lookFromSeed(value.id)),
    x: value.x as number,
    y: value.y as number,
    z: value.z as number,
    rotY: value.rotY as number,
    moving: value.moving === true,
    voice: value.voice === true,
    muted: value.muted !== false,
    sharing: false,
    ...(isDrink(value.drink) ? { drink: value.drink } : {}),
    ...(isBarGame(value.throwing) ? { throwing: value.throwing } : {}),
    ...(value.lite === true ? { lite: true } : {}),
    ...(value.floor ? { floor: value.floor as string } : {}),
    ...(string(value.seat, 40) ? { seat: value.seat as string } : {}),
    ...(typeof value.smoking === 'boolean' ? { smoking: value.smoking } : {}),
  };
}
function pingFields(value: Record<string, unknown>) {
  if (
    !(PING_KINDS as readonly unknown[]).includes(value.kind) ||
    !Array.isArray(value.at) ||
    value.at.length !== 3 ||
    !value.at.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 100000)
  )
    return;
  const raw = value.target;
  let target: PingTarget = { type: 'ground' };
  if (object(raw) && ['worker', 'pet', 'board'].includes(String(raw.type)) && wireId(raw.id))
    target = { type: raw.type as 'worker' | 'pet' | 'board', id: raw.id };
  return { kind: value.kind as PingKind, at: [...value.at] as [number, number, number], target };
}
export function socialCommand(value: unknown): SocialCommand | undefined {
  if (!object(value) || typeof value.t !== 'string' || !(SOCIAL_COMMANDS as readonly string[]).includes(value.t))
    return;
  if (JSON.stringify(value).length > 65536) return;
  if (value.t === 'ping.send') {
    const fields = pingFields(value);
    return fields ? { t: 'ping.send', ...fields } : undefined;
  }
  // No unknown property survives to a destination handler.
  const keys: Record<string, string[]> = {
    move: ['x', 'y', 'z', 'rotY', 'moving'],
    profile: ['name', 'color', 'look'],
    'floor.go': ['floor', 'at'],
    act: ['smoke', 'drink', 'throwing'],
    sit: ['seat'],
    emote: ['emote'],
    chat: ['text'],
    voice: ['voice', 'muted'],
    rtc: ['to', 'data'],
    toss: ['game', 'u', 'v', 'stick', 'n'],
    gong: [],
    horn: [],
    'dice.roll': [],
    'ball.take': [],
    'ball.throw': ['x', 'y', 'z', 'vx', 'vy', 'vz'],
    'car.enter': ['car', 'seat'],
    'car.leave': [],
    'car.drive': ['car', 'x', 'z', 'rotY', 'speed', 'steer'],
    'car.honk': [],
    'jukebox.play': ['track'],
    'jukebox.skip': [],
    'jukebox.stop': [],
  };
  const out: Record<string, unknown> = { t: value.t };
  for (const key of keys[value.t] ?? []) if (Object.hasOwn(value, key)) out[key] = value[key];
  if (value.t === 'rtc' && (!wireId(value.to) || !object(value.data))) return;
  return out as SocialCommand;
}
/** Only presentation/social messages; callers must additionally bind peer IDs and epoch. */
export function socialEvent(value: unknown): SocialEvent | undefined {
  if (
    !object(value) ||
    typeof value.t !== 'string' ||
    !(SOCIAL_EVENTS as readonly string[]).includes(value.t) ||
    JSON.stringify(value).length > 131072
  )
    return;
  if (value.t === 'ping') {
    const fields = pingFields(value);
    if (
      !fields ||
      !wireId(value.id) ||
      !string(value.from, 24) ||
      typeof value.ts !== 'number' ||
      !Number.isFinite(value.ts)
    )
      return;
    return { t: 'ping', id: value.id, from: value.from as string, ts: value.ts, ...fields };
  }
  if (value.t === 'peer.join' || value.t === 'peer.update') {
    const peer = cleanPeer(value.peer);
    return peer ? { t: value.t, peer } : undefined;
  }
  if (
    value.t === 'peer.move' &&
    !['x', 'y', 'z', 'rotY'].every((k) => typeof value[k] === 'number' && Number.isFinite(value[k]))
  )
    return;
  if (value.t === 'rtc' && (!wireId(value.from) || !object(value.data))) return;
  return value as SocialEvent;
}

// The office dog. Every floor has one. The server decides what it does (see server/dog.ts) and sends
// one DogState per leg of its day. Every browser works out from that state where the dog is at any
// moment, so everyone on the floor sees it in the same spot without a stream of moves.

import type { PetFeeling } from './petmood.js';

/** What the dog does once it gets where it's going. */
export type DogAct = 'stand' | 'sit' | 'lie' | 'nap' | 'sniff' | 'bark' | 'wag';

export interface DogState {
  name: string;
  /** Private companions, present only on the enabled lobby's dog message. */
  companions?: DogState[];
  id?: DogPackId;
  activity?: string;
  /** Pack movement is already collision checked; render this segment without smoothing. */
  coordinated?: boolean;
  /** Which of DOG_COATS it wears. */
  coat: number;
  /** What kind of dog it is (see dogBreed for one the page doesn't know). */
  breed: DogBreed;
  /** This leg: from where it was when the leg began, on through each point in turn. Never empty. */
  path: [number, number][];
  /** Meters per second along the path. */
  speed: number;
  /** How long ago the leg began, in ms, as of when the server sent it. */
  elapsed: number;
  act: DogAct;
  /** Which way it faces once it's there (rotation around y; 0 looks down +z). */
  face?: number;
  /** Barking: the worker that needs input. Napping: the worker whose desk it's under. */
  workerId?: string;
  /** The person it's trotting after. */
  following?: string;
  /** Wagging: who just petted it. */
  petBy?: string;
  /** Stable identity and age of the pat, independent of the pack's short movement segments. */
  petAt?: number;
  petElapsed?: number;
  /** How the office's JEV says it feels, while it has said (see server/petmood/). */
  feeling?: PetFeeling;
}

export const DOG_NAME_MAX = 24;

/** Every floor's dog is called this (不理, "pays no mind") until someone names it in ⚙️ Settings. */
export const DOG_NAME = '不理';

/** A floor's dog is one of these, each its own model (dog-<breed>.glb) with the same rig and clips. */
export const DOG_BREEDS = ['pup', 'corgi', 'dachshund', 'pug', 'shiba', 'pomeranian', 'corgi_long'] as const;
export const DOG_PACK_BREEDS = ['golden', 'mameshiba'] as const;
export type DogPackId = 'dajiao' | 'boluo';
export type DogBreed = (typeof DOG_BREEDS)[number] | (typeof DOG_PACK_BREEDS)[number];
/** What ⚙️ Settings calls each breed. */
export const DOG_BREED_NAMES: Record<DogBreed, string> = { pup: '🐶 Pup', corgi: '🦊 Corgi', dachshund: '🌭 Dachshund', pug: '🐾 Pug', shiba: '🍂 Shiba', pomeranian: '🧸 Pomeranian', corgi_long: '🦊 Fluffy corgi', golden: '金毛', mameshiba: '黑色豆柴' };

/** A breed as the office sent it, or the pup when there's none (an older office) or it's one this page doesn't know (a newer one). */
export function dogBreed(breed: unknown): DogBreed {
  return [...DOG_BREEDS, ...DOG_PACK_BREEDS].find((b) => b === breed) ?? 'pup';
}

/** Coats: [body, belly and muzzle, ears]. */
export const DOG_COATS: [string, string, string][] = [
  ['#e0a458', '#fff1d6', '#b36f35'], // golden
  ['#3b3d4f', '#ffffff', '#23242f'], // black and white
  ['#8a5a3b', '#f0d2b0', '#5e3a24'], // chocolate
  ['#f3dcb0', '#fffaf0', '#d9a066'], // cream
  ['#a4acb6', '#f4f6f8', '#6f7884'], // grey
  ['#cf6a45', '#fbe1d2', '#9c4527'], // red
  ['#ffffff', '#ffffff', '#f3e9e2'], // white
  ['#e8742f', '#fffaf2', '#d9622a'], // red and white (the classic corgi: orange-red back and head, white chest, legs and belly)
];
/** The coat of the office's own dog, 不理: the red and white one. */
export const DOG_COAT_CORGI = 7;
/** What ⚙️ Settings calls each coat, in DOG_COATS's order. */
export const DOG_COAT_NAMES = ['Golden', 'Black and white', 'Chocolate', 'Cream', 'Grey', 'Red', 'White', 'Red and white'];

/**
 * How much of its own colour each coat gives off, so a pale one stays pale in the office's warm light
 * and at dusk rather than going beige (the others are as the light makes them).
 */
export const DOG_COAT_GLOW: readonly number[] = [0, 0, 0, 0, 0, 0, 0.42, 0.12];

/** Once it gets to a desk whose worker needs input, it barks this often... */
export const BARK_EVERY_S = 14;
/** ...for this long, then sits there quietly (still pointing) until someone answers. */
export const BARK_FOR_S = 120;

/**
 * The dog every floor starts with: 不理, a long-haired red and white corgi. Someone can still rename it,
 * or pick another breed and coat, in ⚙️ Settings; the floor keeps that (see server/dog.ts).
 */
export function dogDefaults(_floorId: string): { name: string; coat: number; breed: DogBreed } {
  return { name: DOG_NAME, coat: DOG_COAT_CORGI, breed: 'corgi_long' };
}

/** Takes control characters out and trims to DOG_NAME_MAX; '' when nothing's left. */
export function cleanDogName(raw: string): string {
  return raw
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, DOG_NAME_MAX)
    .trim();
}

export function pathLength(path: [number, number][]): number {
  let len = 0;
  for (let i = 1; i < path.length; i++) len += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
  return len;
}

/** Seconds from the start of the leg until it arrives. */
export function legSeconds(s: Pick<DogState, 'path' | 'speed'>): number {
  return s.speed > 0 ? pathLength(s.path) / s.speed : 0;
}

export interface DogPose {
  x: number;
  z: number;
  /** Which way it's facing (rotation around y). */
  heading: number;
  /** Still on its way. */
  moving: boolean;
}

/**
 * Where the dog is `t` seconds into its leg, and which way it faces. A pack dog's leg (`coordinated`) is one of the
 * server's 50 ms steps along a longer way, and the next step can come in a frame or two after this one ends: in
 * between, it waits at the end of the step still on its way, facing the way it was going. Only a step that goes
 * nowhere says it has got there and is doing what it went to do.
 */
export function dogAt(s: Pick<DogState, 'path' | 'speed' | 'face' | 'coordinated'>, t: number): DogPose {
  const p = s.path;
  let left = Math.max(0, t) * s.speed;
  let heading = s.face ?? 0;
  for (let i = 1; i < p.length; i++) {
    const dx = p[i][0] - p[i - 1][0];
    const dz = p[i][1] - p[i - 1][1];
    const len = Math.hypot(dx, dz);
    if (len < 1e-6) continue;
    heading = Math.atan2(dx, dz);
    if (left < len) {
      const k = left / len;
      return { x: p[i - 1][0] + dx * k, z: p[i - 1][1] + dz * k, heading, moving: true };
    }
    left -= len;
  }
  const [x, z] = p[p.length - 1];
  const onTheWay = !!s.coordinated && s.speed > 0 && pathLength(p) > 1e-6;
  return { x, z, heading: onTheWay ? heading : (s.face ?? heading), moving: onTheWay };
}

// What this browser remembers between visits, in localStorage: your profile, your settings, the floor
// you were last on and the spot you were standing in. Every read and write shrugs off blocked storage.

import { randomLook, sanitizeLook, type Look } from '../../shared/avatar';

export interface Profile {
  name: string;
  color: string;
  look: Look;
}

const PROFILE_KEY = 'agent-office.profile';
export const AVATAR_COLORS = ['#ff8a5b', '#4f86f7', '#06d6a0', '#ef476f', '#ffd166', '#9d4edd', '#00b4d8', '#f77f00'];

/** Your saved profile. `look` is missing if you joined before there was a character select screen. */
export function loadProfile(): (Omit<Profile, 'look'> & { look?: Look }) | null {
  try {
    const p = JSON.parse(localStorage.getItem(PROFILE_KEY) ?? 'null');
    if (p && typeof p.name === 'string' && typeof p.color === 'string') {
      return { name: p.name, color: p.color, look: p.look ? sanitizeLook(p.look, randomLook()) : undefined };
    }
  } catch {
    // storage blocked
  }
  return null;
}

/** Without a look, the 3D office still has you pick a character (the 2D view saves only a name). */
export function saveProfile(p: Omit<Profile, 'look'> & { look?: Look }) {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(p));
  } catch {
    // storage blocked
  }
}

export type ViewMode = 'first' | 'third';

/** The panels you can show or hide on screen, from the ☰ menu. */
export type HudPanel = 'workers' | 'people' | 'spend' | 'limits' | 'chat' | 'floor';
/** Out of the way by default: only the chat shows until you turn the rest on. */
export const HUD_DEFAULTS: Record<HudPanel, boolean> = { workers: false, people: false, spend: false, limits: false, chat: true, floor: false };

/** How the office rings when a worker needs you: not at all, once, or again and again until someone's at its terminal. */
export const NEEDS_YOU_SOUNDS = ['off', 'once', 'remind'] as const;
export type NeedsYouSound = (typeof NEEDS_YOU_SOUNDS)[number];

export interface Settings {
  view: ViewMode;
  /** Office sounds, 0–1. */
  volume: number;
  muted: boolean;
  /** The lounge jukebox, 0–1, apart from the office sounds. */
  music: number;
  musicMuted: boolean;
  /** The swish of a page turning as you read at the bookshelf. */
  pageTurns: boolean;
  /** Voice chat sends your mic only while the talk key is held down, instead of whenever you speak (an open mic). */
  pushToTalk: boolean;
  /** The key held down to talk, as a KeyboardEvent.code. */
  talkKey: string;
  /** The key that calls the owl over to you (features/owl/summon.ts), as a KeyboardEvent.code. */
  owlKey: string;
  /** The microphone voice chat uses, by its device id; '' is the browser's own choice. */
  micDevice: string;
  /** With an open mic, how loud you have to be before you're sent, from 0 (anything) to 1 (a raised voice). */
  micGate: number;
  /** Desktop notifications when a worker needs input or finishes while you're in another tab (once the browser allows them). */
  notify: boolean;
  /** The alarm when a worker stops to ask you something: not at all, once, or again every half minute until someone's at its terminal. */
  needsYouSound: NeedsYouSound;
  /** Which panels show on screen. */
  hud: Record<HudPanel, boolean>;
  /** The ☰ menu's actions you pinned to the top bar, by id. */
  pins: string[];
}

/** The key that is held down to talk until someone picks another. */
export const DEFAULT_TALK_KEY = 'KeyV';
/** The key that calls the owl until someone picks another: O and the other letters near it are the desks'. */
export const DEFAULT_OWL_KEY = 'KeyZ';

const SETTINGS_KEY = 'agent-office.settings';
const FLOOR_KEY = 'agent-office.floor';

/** The floor you were last on, to come back to it after a reload. */
export function lastFloor(): string | null {
  try {
    return localStorage.getItem(FLOOR_KEY);
  } catch {
    return null;
  }
}

export function rememberFloor(id: string | null) {
  try {
    if (id) localStorage.setItem(FLOOR_KEY, id);
  } catch {
    // storage blocked
  }
}

const SPOT_KEY = 'agent-office.spot';

/** Where you were standing, on which floor (or the roof), to be back there when you come back in. */
export interface Spot {
  floor: string;
  /** What that floor was called, to say so if it's gone by then. */
  name: string;
  /** The building's map then (see shared/maps): a spot on another map is nowhere on this one. */
  map?: string;
  /** Sitting on its throne. */
  throne?: boolean;
  x: number;
  y: number;
  z: number;
  facing: number;
}

/** The spot you were last in, if this browser has one. */
export function lastSpot(): Spot | null {
  try {
    const s = JSON.parse(localStorage.getItem(SPOT_KEY) ?? 'null');
    const finite = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
    if (s && typeof s.floor === 'string' && s.floor && finite(s.x) && finite(s.y) && finite(s.z) && finite(s.facing)) {
      return { floor: s.floor, name: typeof s.name === 'string' ? s.name : '', ...(typeof s.map === 'string' ? { map: s.map } : {}), ...(s.throne === true ? { throne: true } : {}), x: s.x, y: s.y, z: s.z, facing: s.facing };
    }
  } catch {
    // storage blocked
  }
  return null;
}

export function rememberSpot(s: Spot) {
  try {
    localStorage.setItem(SPOT_KEY, JSON.stringify(s));
  } catch {
    // storage blocked
  }
}

/** Set once the saved view has been moved to the third-person default (see loadSettings). */
const VIEW_DEFAULT_KEY = 'agent-office.view-default';

export function loadSettings(): Settings {
  const s: Settings = { view: 'third', volume: 0.7, muted: false, music: 0.5, musicMuted: false, pageTurns: true, pushToTalk: true, talkKey: DEFAULT_TALK_KEY, owlKey: DEFAULT_OWL_KEY, micDevice: '', micGate: 0.3, notify: true, needsYouSound: 'once', hud: { ...HUD_DEFAULTS }, pins: [] };
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null');
    // 2026-10-02 默认视角改成第三人称：之前存下的 'first' 多半是旧默认值，不是自己选的，只在升级时改一次。
    const viewMigrated = localStorage.getItem(VIEW_DEFAULT_KEY) === 'third';
    if (saved?.view === 'third' || (saved?.view === 'first' && viewMigrated)) s.view = saved.view;
    if (!viewMigrated) localStorage.setItem(VIEW_DEFAULT_KEY, 'third');
    if (typeof saved?.volume === 'number' && Number.isFinite(saved.volume)) s.volume = Math.max(0, Math.min(1, saved.volume));
    if (typeof saved?.muted === 'boolean') s.muted = saved.muted;
    if (typeof saved?.music === 'number' && Number.isFinite(saved.music)) s.music = Math.max(0, Math.min(1, saved.music));
    if (typeof saved?.musicMuted === 'boolean') s.musicMuted = saved.musicMuted;
    if (typeof saved?.pageTurns === 'boolean') s.pageTurns = saved.pageTurns;
    if (typeof saved?.pushToTalk === 'boolean') s.pushToTalk = saved.pushToTalk;
    if (typeof saved?.talkKey === 'string' && /^[A-Za-z0-9]{1,24}$/.test(saved.talkKey)) s.talkKey = saved.talkKey;
    if (typeof saved?.owlKey === 'string' && /^[A-Za-z0-9]{1,24}$/.test(saved.owlKey)) s.owlKey = saved.owlKey;
    if (typeof saved?.micDevice === 'string') s.micDevice = saved.micDevice.slice(0, 200);
    if (typeof saved?.micGate === 'number' && Number.isFinite(saved.micGate)) s.micGate = Math.max(0, Math.min(1, saved.micGate));
    if (typeof saved?.notify === 'boolean') s.notify = saved.notify;
    if (NEEDS_YOU_SOUNDS.includes(saved?.needsYouSound)) s.needsYouSound = saved.needsYouSound;
    for (const k of Object.keys(s.hud) as HudPanel[]) if (typeof saved?.hud?.[k] === 'boolean') s.hud[k] = saved.hud[k];
    if (Array.isArray(saved?.pins)) s.pins = saved.pins.filter((p: unknown): p is string => typeof p === 'string').slice(0, 30);
  } catch {
    // storage blocked
  }
  return s;
}

export function saveSettings(s: Settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    // storage blocked
  }
}

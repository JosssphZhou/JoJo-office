// The parts of the office that belong to one person's setup and are off for everyone else: the boss's
// office with its card table, the Windows machine room, the explainer-video projector, the meeting
// room's reviews, Courier, the king's robes on the boss, the owl, the letter slot and the counselor. The server
// decides which are on from its environment (below) and puts the answer in the page it serves
// (server/http/routes/pages.ts), where client/core/features.ts reads it before the office is built.

import { DISPATCHER_MACHINE } from './dispatcher-machine.js';

export interface OfficeFeatures {
  /** Full local Herdr: AGENT_OFFICE_BOSS_HERDR=1. */
  bossHerdr: boolean;
  /** Optional, privately supplied Riot images and audio: AGENT_OFFICE_PING_ASSETS. */
  pingAssets: boolean;
  /** The boss's office, its card table and the Balatro routes: `AGENT_OFFICE_BOSS_OFFICE=1`. */
  bossOffice: boolean;
  /** The Windows machine room's racks and sign: on once `AGENT_OFFICE_ROOM_HOST` names a host to look at. */
  serverRoom: boolean;
  /** The meeting room's projector screen: on once `AGENT_OFFICE_BRIEFING_DIR` names the folder of films. */
  projector: boolean;
  /**
   * The meeting room's reviews while the office watches herdr (see shared/meeting-room.ts): on once
   * `AGENT_OFFICE_TASK_ROOTS` names the task folders and `AGENT_OFFICE_DISPATCH_BOOK` or
   * `AGENT_OFFICE_DISPATCH_INBOX` says which pane was sent which brief.
   */
  meetingRoom: boolean;
  /** The courier and daily replay, using the original AGENT_OFFICE_DORAEMON switch. */
  doraemon: boolean;
  /** The name of the one person who goes about as the king (see wearsKing in avatar.ts): `AGENT_OFFICE_KING`, '' for nobody. */
  king: string;
  /** The owl in the loft that stands for the main conversation (server/owl): `AGENT_OFFICE_OWL=1`, with the herdr source on. */
  owl: boolean;
  /** What the owl is called where it says its name (its hint, its card, its call key): `AGENT_OFFICE_OWL_NAME`, '' for the page's own word. */
  owlName: string;
  /**
   * The letter slot on the dispatcher machine, which types the boss's letter into the main conversation
   * (shared/mailbox.ts): `AGENT_OFFICE_MAILBOX=1`, and only with the owl, which says which pane that is, and the
   * machine itself (DISPATCHER_MACHINE in shared/dispatcher-machine.ts), which is off.
   */
  mailbox: boolean;
  /** 大脚 and 菠萝, private lobby companions: AGENT_OFFICE_DOG_PACK=1. */
  dogPack: boolean;
  /** Private desktop robot corner: AGENT_OFFICE_ROBOT=1. */
  robot: boolean;
  /** The counselor in the lobby, talking with a Claude pane in herdr (server/counselor): `AGENT_OFFICE_COUNSELOR=1`. */
  counselor: boolean;
  /** Her name over her head and on the dialog box: `AGENT_OFFICE_COUNSELOR_NAME`, '' for the page's own word. */
  counselorName: string;
  /**
   * The three boards on the north wall show our own work instead of GitHub's (shared/workboards.ts): what waits on
   * the boss's decision, what is in progress and what went live. On once `AGENT_OFFICE_TASK_ROOTS` names the task folders.
   */
  workBoards: boolean;
  /** Legacy setting. Public builds always use the generic guard model. */
  guardPersonal: boolean;
}

export const NO_FEATURES: OfficeFeatures = { bossHerdr: false, bossOffice: false, serverRoom: false, projector: false, meetingRoom: false, doraemon: false, king: '', owl: false, owlName: '', mailbox: false, dogPack: false, pingAssets: false, robot: false, counselor: false, counselorName: '', workBoards: false, guardPersonal: false };

/** The replay player's paths (server/http/routes/doraemon.ts): the newest timelapse, and the films. */
export const DORAEMON_TIMELAPSE = { latest: '/doraemon/timelapse/latest', video: '/doraemon/timelapse/video/' } as const;

/** A name as the office keeps one (the king's, the owl's): trimmed and at most 24 characters (see the profile message). */
const kingName = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 24) : '');

/** The global the server's page sets, holding an `OfficeFeatures`. */
export const FEATURES_GLOBAL = '__OFFICE_FEATURES__';

const TRUE = /^(1|true|yes|on)$/i;

/** Which parts are on, from the environment the office was started with. */
export function featuresFromEnv(env: Readonly<Record<string, string | undefined>>): OfficeFeatures {
  return {
    bossHerdr: env.AGENT_OFFICE_BOSS_HERDR === '1',
    pingAssets: !!env.AGENT_OFFICE_PING_ASSETS?.trim(),
    bossOffice: TRUE.test((env.AGENT_OFFICE_BOSS_OFFICE ?? '').trim()),
    serverRoom: !!env.AGENT_OFFICE_ROOM_HOST?.trim(),
    projector: !!env.AGENT_OFFICE_BRIEFING_DIR?.trim(),
    meetingRoom: !!env.AGENT_OFFICE_TASK_ROOTS?.trim() && !!(env.AGENT_OFFICE_DISPATCH_BOOK?.trim() || env.AGENT_OFFICE_DISPATCH_INBOX?.trim()),
    doraemon: TRUE.test((env.AGENT_OFFICE_DORAEMON ?? '').trim()),
    king: kingName(env.AGENT_OFFICE_KING),
    dogPack: env.AGENT_OFFICE_DOG_PACK === '1',
    robot: env.AGENT_OFFICE_ROBOT === '1',
    workBoards: !!env.AGENT_OFFICE_TASK_ROOTS?.trim(),
    owl: TRUE.test((env.AGENT_OFFICE_OWL ?? '').trim()),
    owlName: kingName(env.AGENT_OFFICE_OWL_NAME),
    mailbox: DISPATCHER_MACHINE && TRUE.test((env.AGENT_OFFICE_OWL ?? '').trim()) && TRUE.test((env.AGENT_OFFICE_MAILBOX ?? '').trim()),
    counselor: TRUE.test((env.AGENT_OFFICE_COUNSELOR ?? '').trim()),
    counselorName: kingName(env.AGENT_OFFICE_COUNSELOR_NAME),
    guardPersonal: env.AGENT_OFFICE_GUARD_LOOK === 'personal',
  };
}

/** What the page holds, checked: anything that is not `true` for a part means that part is off. */
export function parseFeatures(raw: unknown): OfficeFeatures {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return { bossHerdr: r.bossHerdr === true, bossOffice: r.bossOffice === true, serverRoom: r.serverRoom === true, projector: r.projector === true, meetingRoom: r.meetingRoom === true, doraemon: r.doraemon === true, king: kingName(r.king), owl: r.owl === true, owlName: kingName(r.owlName), mailbox: r.mailbox === true, dogPack: r.dogPack === true, pingAssets: r.pingAssets === true, robot: r.robot === true, counselor: r.counselor === true, counselorName: kingName(r.counselorName), workBoards: r.workBoards === true, guardPersonal: r.guardPersonal === true };
}

/** `html` with the features set for the page's scripts, as the first thing in its head (or in front of everything, with no head). */
export function withFeatures(html: string, features: OfficeFeatures): string {
  // `<` escaped, so a name can't close the script tag.
  const tag = `<script>window.${FEATURES_GLOBAL}=${JSON.stringify(parseFeatures(features)).replace(/</g, '\\u003c')};</script>`;
  const head = /<head(\s[^>]*)?>/i.exec(html);
  return head ? html.slice(0, head.index + head[0].length) + tag + html.slice(head.index + head[0].length) : tag + html;
}

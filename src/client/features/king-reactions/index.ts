/**
 * The king's face reacts to the office's events: a laugh at what went well, a surprise at a new
 * pending decision or a visitor walked out by the guard, thinking on the throne or the boss's chair,
 * sleepy while dozing at the desk (see mood.ts for how the brief and lasting ones take turns).
 */
import * as THREE from 'three';
import { COUNSELOR_PLACE } from '../../../shared/counselor-place';
import type { Ctx } from '../../core/context';
import { features } from '../../core/features';
import type { Parts } from '../../core/parts';
import { store } from '../../state';
import { kingFaceFor, type KingFace } from '../../world/character/person-king-face';
import type { Person } from '../../world/character';
import { isBoss } from '../away/policy';
import { Mood, NewDecisions, type Brief, type Expression, type Lasting } from './mood';

type Deps = Pick<Parts, 'staffCard' | 'views' | 'peers' | 'owl' | 'workBoards'>;

/** The seat that has the king thinking: the boss's chair (the throne is each map's own, see plan().throne). */
const BOSS_CHAIR = 'boss-chair';
/** The same new decision can come in from the queue, the board and the castle a few seconds apart: one surprise for them. */
const DECISION_QUIET_MS = 10_000;

/** World-space speaker position to the eye's small, head-local look range. */
export function lookAtSpeaker(head: THREE.Object3D, speaker: THREE.Vector3): [number, number] {
  head.updateWorldMatrix(true, false);
  const at = head.worldToLocal(speaker.clone());
  return [THREE.MathUtils.clamp(Math.atan2(at.x, at.z) / .8, -1, 1),
    THREE.MathUtils.clamp(Math.atan2(at.y - .11, Math.hypot(at.x, at.z)) / .5, -1, 1)];
}

export function installKingReactions(ctx: Ctx, parts: Deps) {
  if (!features.king) return;
  const moods = new WeakMap<KingFace, Mood>();
  const moodOf = (face: KingFace) => {
    let mood = moods.get(face);
    if (!mood) moods.set(face, (mood = new Mood(face)));
    return mood;
  };
  const react = (person: Person | undefined, expression: Brief) => {
    const face = person && kingFaceFor(person.rig.head);
    if (face) moodOf(face).play(expression, performance.now());
  };
  const laugh = (person: Person | undefined) => react(person, 'laugh');
  const peer = (id: string) => id === store.you ? ctx.me : parts.peers.remotes.get(id)?.person;
  /** Every king on your floor as you see them: yours, and anyone else's. */
  const everyone = (expression: Brief) => {
    react(ctx.me, expression);
    for (const r of parts.peers.remotes.values()) react(r.person, expression);
  };
  const celebrate = () => everyone('laugh');

  // ---- Surprise: a new pending decision, wherever it shows up first ------------------------------------
  const decisions = new NewDecisions();
  let surprisedAt = -Infinity;
  const decided = (source: string, floor: string | null, ids: Iterable<string>) => {
    if (!decisions.see(source, floor, ids)) return;
    const now = performance.now();
    if (now - surprisedAt < DECISION_QUIET_MS) return;
    surprisedAt = now;
    everyone('surprise');
  };
  const queued = (q: { items: { kind: string; file?: string }[] } | undefined) => {
    if (q) decided('queue', null, q.items.flatMap((i) => (i.kind === 'decision' && i.file ? [i.file] : [])));
  };
  ctx.messages.on('welcome', (m) => queued(m.bossQueue));
  ctx.messages.on('boss.queue', (m) => queued(m.queue));
  store.on('castle', () => {
    if (store.castle) decided('castle', store.floor, store.castle.decisions.map((d) => d.id));
  });
  // A visitor walked out by the guard, on your floor where the king can see it.
  ctx.messages.on('guard.escort', (m) => {
    const p = store.peers.get(m.visitor);
    if (m.phase === 'start' && p && store.onMyFloor(p)) everyone('surprise');
  });

  // ---- Lasting: thinking on the throne or the boss's chair, sleepy dozing at the desk ------------------
  const thinkingSeat = (seatId: string | undefined) => !!seatId && (seatId === BOSS_CHAIR || seatId === ctx.plan().throne?.id);
  const myName = () => store.peers.get(store.you)?.name ?? store.profile.name;
  const holdFor = (seatId: string | undefined, name: string | undefined): Lasting =>
    store.away?.status.state === 'idle' && isBoss(store.away, name) ? 'sleepy' : thinkingSeat(seatId) ? 'think' : 'smile';
  /** A place's key ("boss-chair:0") to its seat's id. */
  const seatIdOf = (key: string | undefined) => {
    const i = key?.lastIndexOf(':') ?? -1;
    return key && i > 0 ? key.slice(0, i) : key;
  };
  const keepMood = (person: Person, hold: Lasting, now: number) => {
    const face = kingFaceFor(person.rig.head);
    if (face) moodOf(face).keep(hold, now);
  };
  let deployed = false, version: string | null = null;
  ctx.messages.on('welcome', m => {
    // Survives the office's intentional reload after an upgrade, scoped to this tab and origin.
    const key = 'agent-office.king-version';
    let before = version;
    try {
      before ??= sessionStorage.getItem(key);
      sessionStorage.setItem(key, m.version);
    } catch { /* In-memory version tracking still works if tab storage is unavailable. */ }
    deployed = !!before && before !== m.version;
    version = m.version;
  });
  ctx.messages.on('merge.celebrate', celebrate);
  ctx.messages.on('gong', m => { if (m.why === 'merged' || m.why === 'queue') celebrate(); });
  // After Net's existing gates and an actual send; typing, cancelled wheels and offline actions do not react.
  ctx.net.onSent(m => {
    if (m.t === 'emote' || m.t === 'ping.send' || m.t === 'owl.call') laugh(ctx.me);
  });
  ctx.messages.on('peer.emote', m => laugh(peer(m.id)));
  ctx.messages.on('peer.owlcall', m => laugh(peer(m.id)));
  ctx.messages.on('ping', m => { if (m.from !== store.you) laugh(peer(m.from)); });

  let said: { worker?: string; peer?: string; until: number } | undefined;
  ctx.messages.on('desk.said', m => { said = { worker: m.workerId, until: performance.now() + 4000 }; });
  ctx.messages.on('chat', m => { if (m.from !== store.you) said = { peer: m.from, until: performance.now() + 4000 }; });
  let lastCard: string | undefined, lastCounselor = false;
  let lastBoard: readonly unknown[] | undefined;
  const position = new THREE.Vector3();
  const workerHead = (id: string): THREE.Vector3 | undefined => {
    const root = parts.views.workerViews.get(id)?.model.root ?? (parts.owl?.pickable()?.id === id ? parts.owl.pickable()?.root : undefined);
    if (!root?.parent) return;
    root.getWorldPosition(position);
    position.y += 1.2 * root.scale.y;
    return position;
  };
  ctx.ticks.add('pre', ({ now }) => {
    // Use real elapsed time even when an unfocused page caps its animation dt.
    keepMood(ctx.me, holdFor(ctx.player.seat?.seatId, myName()), now);
    for (const [id, r] of parts.peers.remotes) {
      const p = store.peers.get(id);
      keepMood(r.person, holdFor(seatIdOf(p?.seat), p?.name), now);
    }
    const board = parts.workBoards?.decisions();
    if (board && board !== lastBoard) decided('board', store.floor, board.map((c) => c.key));
    lastBoard = board;
    const card = parts.staffCard.openId(), counselor = ctx.activities.running('counselor');
    if ((card && card !== lastCard) || (counselor && !lastCounselor)) laugh(ctx.me);
    lastCard = card; lastCounselor = counselor;
    const face = kingFaceFor(ctx.me.rig.head);
    if (!face) return;
    if (deployed) { deployed = false; celebrate(); }
    let target: THREE.Vector3 | undefined;
    let loudest = .03;
    for (const [id, r] of parts.peers.remotes) {
      const p = store.peers.get(id);
      if (!p || !store.onMyFloor(p) || !p.voice || p.muted) continue;
      const level = ctx.voice.levelOf(id);
      if (level <= loudest) continue;
      loudest = level;
      target = r.person.rig.head.getWorldPosition(position);
      target.y += .11;
    }
    if (!target && counselor) target = position.set(COUNSELOR_PLACE.x, 1.28, COUNSELOR_PLACE.z);
    if (!target && card) target = workerHead(card);
    if (!target && said && now < said.until) {
      if (said.worker) target = workerHead(said.worker);
      else if (said.peer) target = parts.peers.remotes.get(said.peer)?.person.rig.head.getWorldPosition(position);
    }
    face.look(...(target ? lookAtSpeaker(ctx.me.rig.head, target) : [0, 0] as [number, number]));
  });
  store.on('floor', () => { said = undefined; lastCard = undefined; lastCounselor = false; });
  return {
    /** What `person`'s king face (yours by default) was last told to show, for a look from the page (__office.king). */
    shown: (person: Person = ctx.me): Expression | null => {
      const face = kingFaceFor(person.rig.head);
      return (face && moods.get(face)?.shown) ?? null;
    },
  };
}

import { tr, trf } from '../../i18n';
/**
 * The boards on the walls: the issues board (the open issues nobody has started on, less the cards
 * someone's carrying around), the PR board, the services board, the task queue, the machine monitor
 * and the meeting room's two. What E does at each is defined with it.
 */
import type * as THREE from 'three';
import type { BotKind } from '../../../shared/boardbots';
import type { GhIssue } from '../../../shared/protocol';
import type { Ctx } from '../../core/context';
import { aside, boardHint, hintTitle, key, onE } from '../../core/hint';
import { observing } from '../../shared/hiring';
import { store, type Topic } from '../../state';
import { openBoard } from '../../ui/boards';
import { inProgress } from '../../ui/github/progress';
import type { BoardActions } from '../../ui/github/prompts';
import { clip } from '../../ui/dom';
import { openIssue } from '../../ui/pull';
import { openServices } from '../../ui/services';
import { BoardTexture, QueueBoardTexture, ServicesBoardTexture } from './world';
import { MachineTexture } from './machine';
import { boardFeed } from './herdr-feed';
import { MeetingBoardTexture, MeetingSignTexture } from './meeting';
import type { World } from '../../world/world';
import { features } from '../../core/features';
import { boardLabel } from '../../world/board-label';
import { BOARDS } from '../../../shared/layout';

// The kinds of thing you can use that this defines (see InteractKinds in world/types.ts).
declare module '../../world/types' {
  interface InteractKinds {
    issues: true;
    pulls: true;
    services: true;
    queue: true;
  }
}

export interface BoardsDeps {
  /** The note on the issues board you're pointing at, if any (see aimedNote in input/pointer.ts). */
  aimedNote(): GhIssue | null;
  /** Takes an issue's card off the board, into your hands (see features/carrying). */
  pickUp(it: GhIssue): void;
  /** What a board's buttons do: hand an issue to a worker, call a meeting about it… */
  boardActions(): BoardActions;
  /** The task queue's window. */
  showQueue(): void;
  /** Opens a board's read-only list in the herdr observer and the visitor office, where the boards start nothing (see features/boardbots). */
  openList(kind: BotKind): void;
}

export function installBoards(ctx: Ctx, deps: BoardsDeps) {
  const { office } = ctx;
  // Boards: each draws onto a canvas texture, redrawn whenever what it shows changes. The same
  // texture goes on that board in whichever world you're in (see dressBoards).
  function mountBoard(mesh: THREE.Mesh | undefined, texture: THREE.Texture, render: () => void, topics: Topic[]) {
    if (mesh) showOn(mesh, texture);
    for (const topic of topics) store.on(topic, render);
    render();
  }
  function showOn(mesh: THREE.Mesh, texture: THREE.Texture) {
    const mat = mesh.material as THREE.MeshBasicMaterial;
    if (mat.map === texture) return;
    mat.map = texture;
    mat.needsUpdate = true;
  }
  /** Issues whose cards someone on this floor is carrying around, so they're missing from the board. */
  function offBoard(): Set<number> {
    const off = new Set<number>();
    const carrying = ctx.carrying();
    if (carrying) off.add(carrying.issue);
    for (const p of store.peers.values()) if (p.carrying && p.id !== store.you && store.onMyFloor(p)) off.add(p.carrying.issue);
    return off;
  }
  /** While the wall shows our own work (features/workboards), its three boards' faces are that feature's. */
  const wallFaces: Partial<Record<'issues' | 'queue' | 'pulls', THREE.Texture>> = {};
  /** A work board says only what it is: there is nothing to open on it. */
  const wallHint = (key: 'issues' | 'queue' | 'pulls') => ({ k: '', parts: [hintTitle(boardLabel(key, BOARDS[key].label))] });
  const issuesTex = new BoardTexture('issues');
  // The cork holds the issues nobody has started on: one that's in progress comes off it, as a closed one does.
  const renderIssuesBoard = () => {
    const off = offBoard();
    // In a herdr floor the wall shows the robots' list (see herdr-feed.ts), which has no cards to carry off it.
    const from = issuesFeed.state() ?? store.issues;
    issuesTex.render({ ...from, items: from.items.filter((i) => !off.has(i.number) && !inProgress(i, store.taskForIssue(i.number))) });
  };
  const issuesFeed = boardFeed('issues', () => renderIssuesBoard());
  // The queue too: a task that starts running takes its issue off the board before GitHub says it's assigned.
  mountBoard(office.boardMeshes.issues, issuesTex.texture, renderIssuesBoard, ['issues', 'queue']);
  let carriedOff = '';
  store.on('peers', () => {
    const k = [...offBoard()].join(',');
    if (k === carriedOff) return;
    carriedOff = k;
    renderIssuesBoard();
  });
  /** Your card came off the board or went back on it (see features/carrying). */
  function cardMoved() {
    carriedOff = [...offBoard()].join(',');
    renderIssuesBoard();
  }
  const pullsTex = new BoardTexture('pulls');
  const renderPullsBoard = () => pullsTex.render(pullsFeed.state() ?? store.pulls, store.workers);
  const pullsFeed = boardFeed('pulls', () => renderPullsBoard());
  mountBoard(office.boardMeshes.pulls, pullsTex.texture, renderPullsBoard, ['pulls']);
  // PR notes name the desk they came from. Redraw when that changes, not on every worker update.
  let deskLinks = '';
  store.on('workers', () => {
    const k = JSON.stringify([...store.workers.values()].filter((w) => w.worktree).map((w) => [w.worktree!.branch, w.pr?.number, w.name, w.color, w.deskId]));
    if (k === deskLinks) return;
    deskLinks = k;
    renderPullsBoard();
  });
  const servicesTex = new ServicesBoardTexture();
  const renderServicesBoard = () => servicesTex.render(store.services.items, store.workers);
  mountBoard(office.boardMeshes.services, servicesTex.texture, renderServicesBoard, ['services', 'workers']);
  const queueTex = new QueueBoardTexture();
  const renderQueueBoard = () => queueTex.render(store.queue, store.workers);
  mountBoard(office.boardMeshes.queue, queueTex.texture, renderQueueBoard, ['queue', 'workers']);
  ctx.interactions.define('issues', {
    reach: 9,
    hint: () => {
      if (features.workBoards) return wallHint('issues');
      if (observing()) return boardHint(tr("📌 Issues board"));
      const aimedNote = deps.aimedNote();
      if (aimedNote) return { k: String(aimedNote.number), parts: [hintTitle(clip(`📌 #${aimedNote.number} ${aimedNote.title}`, 60)), key('E', tr("Take it")), key('O', tr("Read it"))] };
      return issuesTex.hasNotes ? { k: 'notes', parts: [hintTitle(tr("📌 Issues board")), key('E', tr("Open")), aside(tr("or point at a note to take it"))] } : boardHint(tr("📌 Issues board"));
    },
    use: (_it, key, note) => {
      if (features.workBoards) return;
      if (observing()) return key === 'E' ? deps.openList('issues') : undefined;
      // A note on the issues board: E takes it straight off the cork, O opens it to read first.
      if (note && key === 'E') return deps.pickUp(note);
      if (note && key === 'O') return openIssue(note, ctx.net, deps.boardActions());
      if (key === 'E') openBoard('issues', ctx.net, deps.boardActions());
    },
  });
  ctx.interactions.define('pulls', {
    reach: 9,
    hint: () => (features.workBoards ? wallHint('pulls') : boardHint(tr("🔀 Pull request board"))),
    use: onE(() => (features.workBoards ? undefined : observing() ? deps.openList('pulls') : openBoard('pulls', ctx.net, deps.boardActions()))),
  });
  ctx.interactions.define('services', {
    reach: 9,
    hint: () => boardHint(tr("🌐 Services board")),
    use: onE(() => openServices()),
  });
  ctx.interactions.define('queue', {
    reach: 9,
    hint: () => {
      if (features.workBoards) return wallHint('queue');
      if (observing()) return boardHint(tr("📋 Task queue"));
      const n = store.queue.tasks.filter((t) => t.status !== 'done').length;
      return { k: String(n), parts: [hintTitle(trf("📋 Task queue{0}", n ? `\u2003${n}` : '')), key('E', tr("Open"))] };
    },
    use: onE(() => (features.workBoards ? undefined : observing() ? deps.openList('queue') : deps.showQueue())),
  });
  // The machine monitor on the west wall.
  const machineTex = new MachineTexture();
  mountBoard(office.machineScreen, machineTex.texture, () => machineTex.render(store.machine), ['machine']);
  // The meeting room: its output as it's written on the back wall, and how it's going on the door.
  const meetingBoardTex = new MeetingBoardTexture();
  mountBoard(office.meetingBoard, meetingBoardTex.texture, () => meetingBoardTex.render(store.meeting), ['meeting']);
  const meetingSignTex = new MeetingSignTexture();
  mountBoard(office.meetingSign, meetingSignTex.texture, () => meetingSignTex.render(store.meeting), ['meeting']);
  /** What is on the meeting room's two boards: a meeting's own, or (watching herdr) the reviews' (see features/meeting/room.ts). */
  const meetingFaces: { board: THREE.Texture; sign: THREE.Texture } = { board: meetingBoardTex.texture, sign: meetingSignTex.texture };
  function setMeetingFaces(board: THREE.Texture, sign: THREE.Texture) {
    Object.assign(meetingFaces, { board, sign });
    const w = ctx.world();
    if (w.meetingBoard) showOn(w.meetingBoard, board);
    if (w.meetingSign) showOn(w.meetingSign, sign);
  }
  /** Puts every board's texture up on `w`'s boards. */
  function dressBoards(w: World) {
    showOn(w.boardMeshes.issues, wallFaces.issues ?? issuesTex.texture);
    showOn(w.boardMeshes.pulls, wallFaces.pulls ?? pullsTex.texture);
    showOn(w.boardMeshes.services, servicesTex.texture);
    showOn(w.boardMeshes.queue, wallFaces.queue ?? queueTex.texture);
    if (w.meetingBoard) showOn(w.meetingBoard, meetingFaces.board);
    if (w.meetingSign) showOn(w.meetingSign, meetingFaces.sign);
  }

  /** Puts `faces` on the three boards on the north wall, here and in whichever world you go to. */
  function setWallFaces(faces: Partial<Record<'issues' | 'queue' | 'pulls', THREE.Texture>>) {
    Object.assign(wallFaces, faces);
    const w = ctx.world();
    for (const [key, tex] of Object.entries(faces) as ['issues' | 'queue' | 'pulls', THREE.Texture][]) showOn(w.boardMeshes[key], tex);
  }

  return { issuesTex, renderPullsBoard, renderServicesBoard, renderQueueBoard, dressBoards, cardMoved, setMeetingFaces, setWallFaces };
}

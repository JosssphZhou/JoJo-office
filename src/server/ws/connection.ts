import { safeArrival } from '../visitor-rules/policy.js';
import { isHerdr } from '../herdr/mode.js';
import { bossReports } from '../boss-queue/index.js';
import { randomBytes } from 'node:crypto';
import type { WebSocket } from 'ws';
import type { Session } from '../auth.js';
import type { ClientMsg } from '../../shared/protocol.js';
import { elevatorSpot } from '../../shared/layout.js';
import { lookFromSeed, sanitizeLook, wearFromParam } from '../../shared/avatar.js';
import { ROOF } from '../../shared/rooftop.js';
import { CASTLE_FLOOR } from '../../shared/castle.js';
import type { Ctx } from '../office/context.js';
import { newClient } from '../office/client.js';
import { COLOR_RE, spotFrom, str } from '../office/input.js';
import { floorView, roofView, screensOf } from '../office/views.js';
import { dispatch } from './dispatch.js';
import { features } from './handlers/index.js';
import { mapNews } from './handlers/settings.js';

/**
 * Someone came in: where they arrive and who they are, the welcome with everything they see, and
 * then whatever they send, until they leave.
 */
export function onConnection(ctx: Ctx, ws: WebSocket, url: URL, session: Session, authenticated?: () => boolean, visitorToken?: string, lanVisitor = false, localObserver = false) {
  if (lanVisitor) {
    url.searchParams.set('floor', 'herdr-all');
    for (const key of ['x', 'y', 'z', 'rotY']) url.searchParams.delete(key);
  }
  const { cfg, accounts, clients, chat, building, floors, maps, team, upgrader, ledger, webhook, machine, sky, themes, prompts, leaveOnMerge, signins } = ctx;
  const { sendTo, broadcast, floorInfos, floorsChanged, arrivalFloor, meOf, accountsChanged, limitsOf } = ctx;
  const id = randomBytes(5).toString('hex');
  // Back on the floor they were on before a reload, a restart or closing the tab, else the first floor.
  // The castle is the boss's (shared/castle.ts): anyone else back for it starts on the first floor.
  const wanted = url.searchParams.get('floor') === CASTLE_FLOOR && !authenticated && !localObserver ? null : url.searchParams.get('floor');
  // Their floor's gone since (taken off the building, or its checkout deleted): up to the roof instead.
  const gone = !!wanted && wanted !== ROOF && !floors.has(wanted);
  // Up on the roof, as long as there's a building under it.
  const onRoof = (wanted === ROOF || gone) && floors.size > 0;
  const floor = onRoof ? undefined : arrivalFloor(wanted);
  // Back where they were standing on it too; anywhere else, they arrive by elevator.
  const back = !gone && wanted !== null && (onRoof || floor?.id === wanted);
  const spot = (back && spotFrom(url.searchParams)) || { ...elevatorSpot(), y: 0, rotY: 0 };
  const account = session.account;
  // An account's name is its own; on the shared password people pick one.
  const name = session.desktopName ?? account?.name ?? (str(url.searchParams.get('name'), 24).trim() || `Guest ${id.slice(0, 3)}`);
  const colorParam = url.searchParams.get('color') ?? '';
  const intParam = (k: string) => (url.searchParams.get(k) ? Number(url.searchParams.get(k)) : undefined);
  const me = { ...meOf(account?.id), ...(session.desktopName ? { account: { name: session.desktopName, role: 'member' as const } } : {}), ...(!authenticated ? { admin: false } : {}), visitor: !authenticated && !localObserver, canGrantTerminals: (!!authenticated || localObserver) && (!account || account.role === 'admin' || (!!ctx.features.king && account.name === ctx.features.king)) };
  const client = newClient(id, ws, { accountId: account?.id, admin: me.admin }, {
    id,
    name,
    color: COLOR_RE.test(colorParam) ? colorParam : '#4f86f7',
    look: sanitizeLook({ skin: intParam('skin'), hair: intParam('hair'), style: intParam('style'), outfit: url.searchParams.get('outfit'), suit: url.searchParams.get('suit'), wear: wearFromParam(url.searchParams.get('wear')) }, lookFromSeed(id)),
    x: spot.x,
    y: spot.y,
    z: spot.z,
    // The way they were facing, or out through the elevator's doors.
    rotY: spot.rotY,
    moving: false,
    voice: false,
    muted: true,
    sharing: false,
    ...(account ? { account: true } : {}),
    ...(url.searchParams.get('lite') === '1' ? { lite: true } : {}),
    ...(onRoof ? { floor: ROOF } : floor ? { floor: floor.id } : {}),
  });
  // Maps of your own may have been added or edited since: everyone already in hears first.
  const mapWas = maps.pick();
  if (maps.reload()) mapNews(ctx, mapWas);
  client.desktopName = session.desktopName;
  client.authenticated = authenticated;
  client.localObserver = localObserver;
  if (lanVisitor) { client.lanVisitor = true; client.visitorMode = true; }
  client.signedIn = !!authenticated;
  client.role = account?.role;
  if (me.visitor) client.peer.visitor = { terminals: false };
  client.visitorToken = visitorToken;
  safeArrival(client);
  clients.set(id, client);
  if (account) accounts.seen(account.id);
  ws.on('pong', () => (client.isAlive = true));

  sendTo(client, {
    t: 'welcome',
    you: id,
    peers: [...clients.values()].map((c) => c.peer),
    floors: floorInfos(),
    projectsDir: building.projectsDirState(),
    ice: cfg.iceServers,
    chat: chat.recent(50),
    invites: team.available || !!cfg.tailnet,
    version: upgrader.version,
    upgrade: upgrader.state,
    usage: ledger.state(),
    limits: limitsOf(client).state,
    me,
    notify: webhook.state(),
    machine: machine.state(),
    sky: sky.state,
    theme: themes.state(),
    map: maps.state(),
    prompts: prompts.state(),
    leaveOnMerge: leaveOnMerge.state(),
    ...(onRoof ? roofView(ctx) : floorView(ctx, floor)),
    ...bossReports(ctx)?.welcome(client),
  });
  for (const f of features) f.arrived?.(ctx, client);
  screensOf(ctx, client, floor);
  broadcast({ t: 'peer.join', peer: client.peer }, id);
  if (account) accountsChanged(); // now online
  floorsChanged();
  if (floor) {
    floor.arrived();
    // Anyone whose process ended since (exited, or failed to resume) gets up as you walk in.
    if (!isHerdr(cfg)) floor.workers.wakeAll();
  }
  if (!isHerdr(cfg)) limitsOf(client).refresh();
  if (account) {
    sendTo(client, { t: 'signins', state: signins.state(account.id) });
    void signins.look(account.id);
  }

  ws.on('message', (raw) => {
    let msg: ClientMsg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object' || client.out) return;
    dispatch(ctx, client, msg);
  });
  ws.on('close', () => {
    clients.delete(id);
    // Each feature lets go of what they had (see FeatureHooks), then of what they had on each floor.
    for (const f of features) f.closed?.(ctx, client);
    for (const floor of floors.values()) for (const f of features) f.closedOn?.(ctx, client, floor);
    broadcast({ t: 'peer.leave', id });
    if (account) accountsChanged();
    floorsChanged();
  });
  ws.on('error', () => ws.terminate());
}

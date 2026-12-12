import { startFederation, type FederationOptions } from './federation/index.js';
import { federationOf } from './federation/registry.js';
import { startDesktopLogin } from './desktop-login/index.js';
import { CASTLE_FLOOR } from '../shared/castle.js';
import { startBossHerdr, type BossHerdrOptions } from './boss-herdr/index.js';
import { startAway, type AwayOptions } from './away/index.js';
import { startWaitingFirst, type WaitingFirstStart } from './waiting-first/index.js';
import { validateObserver } from './herdr/mode.js';
import http from 'node:http';
import https from 'node:https';
import type { Config } from './config.js';
import { resolveCommand } from './workers.js';
import type { Ctx } from './office/context.js';
import { messaging } from './office/messaging.js';
import { createCore } from './office/core.js';
import { floorHelpers, openFloors } from './office/floors.js';
import { createLateServices, createServices } from './office/services.js';
import { people } from './office/people.js';
import { navigation } from './office/navigation.js';
import { gates } from './office/gates.js';
import { startTimers } from './office/timers.js';
import { findPublicDir } from './http/static.js';
import { requestHandler } from './http/router.js';
import { routesFor } from './http/routes/index.js';
import { featuresFromEnv, type OfficeFeatures } from '../shared/features.js';
import { startHookServer } from './hooks/server.js';
import { acceptWebSockets } from './ws/upgrade.js';
import { startLanVisitor, type LanVisitorConfig } from './lan-visitor/index.js';
import { startHerdr } from './herdr.js';
import { startBossQueue, type BossQueueOptions } from './boss-queue/index.js';
import { counselorOf, type CounselorOptions } from './counselor/index.js';

/** What a test can set about how the office starts: the client bundle it serves, instead of the built one. */
export interface StartOptions {
  federation?: FederationOptions | null;
  publicDir?: string;
  away?: AwayOptions;
  bossHerdr?: BossHerdrOptions;
  /** Which personal parts are on, instead of what the environment says (see shared/features.ts). */
  features?: OfficeFeatures;
  herdr?: Parameters<typeof startHerdr>[1];
  bossQueue?: BossQueueOptions;
  counselor?: CounselorOptions;
  lanVisitor?: LanVisitorConfig | null;
  /** Who to answer first: what decides it, instead of what the environment says (see waiting-first/index.ts). */
  waitingFirst?: WaitingFirstStart;
}

export async function startServer(cfg: Config, opts: StartOptions = {}) {
  validateObserver(cfg);
  const publicDir = opts.publicDir ?? findPublicDir();
  // Everything the office's parts share (see office/context.ts), filled in a stage at a time in the
  // order the office has always started up in: the hook server already answers the workers still
  // running from the last office while the floors open.
  const ctx = {} as Ctx;
  Object.assign(ctx, messaging(ctx), floorHelpers(ctx), people(ctx), navigation(ctx), gates(ctx));
  Object.assign(ctx, createCore(cfg, publicDir, opts.features ?? featuresFromEnv(process.env)));
  if (opts.counselor) counselorOf(ctx, opts.counselor);
  const { hookServer, hookPort } = await startHookServer(ctx);
  Object.assign(ctx, createServices(ctx));
  Object.assign(ctx, await openFloors(ctx, hookPort));
  Object.assign(ctx, createLateServices(ctx));
  const stopBossQueue = await startBossQueue(ctx, opts.bossQueue);
  const herdr = await startHerdr(ctx, opts.herdr);

  const stopBossHerdr = startBossHerdr(ctx, opts.bossHerdr);
  const stopAway = startAway(ctx, opts.away);
  const stopWaitingFirst = startWaitingFirst(ctx, opts.waitingFirst);

  // --- HTTP ------------------------------------------------------------------------------------
  const localHandler = requestHandler(ctx, routesFor(ctx.features, opts.away?.env));
  const handler = (req: http.IncomingMessage, res: http.ServerResponse) => { if (!federationOf(ctx)?.http(req, res)) void localHandler(req, res); };
  const server = cfg.tls ? https.createServer({ cert: cfg.tls.cert, key: cfg.tls.key }, handler) : http.createServer(handler);

  // --- WebSocket -------------------------------------------------------------------------------
  acceptWebSockets(ctx, server);
  const stopTimers = startTimers(ctx);

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(cfg.port, cfg.host, () => resolve());
  });
  const stopDesktopLogin = startDesktopLogin(ctx);
  const stopFederation = startFederation(ctx, opts.federation);
  const { services, tailnet } = ctx;
  services.start();
  tailnet.start(() => services.list().map((s) => s.port));

  /** With `keep` (a restart), workers' terminals keep running for the next office to pick up. */
  const shutdown = (keep = false) => {
    stopFederation();
    stopDesktopLogin();
    stopBossHerdr();
    stopBossQueue();
    stopAway();
    stopWaitingFirst();
    stopTimers();
    herdr.stop();
    ctx.cancelFloorsChanged();
    ctx.upgrader.stop();
    services.stop();
    tailnet.stop();
    ctx.webhook.stop();
    ctx.machine.stop();
    ctx.sky.stop();
    ctx.themes.stop();
    for (const f of ctx.floors.values()) f.shutdown(keep);
    ctx.building.shutdown(keep);
    ctx.ledger.flush();
    ctx.limits.close();
    for (const a of ctx.accountLimits.values()) a.reader.close();
    ctx.signins.shutdown();
    for (const c of ctx.clients.values()) c.ws.close();
    server.close();
    hookServer.close();
  };

  /** A link (path and fragment) that signs one browser in, once; see Auth.linkKey. */
  const signInLink = () => `/login#key=${ctx.auth.linkKey()}`;
  const lanVisitor = await startLanVisitor(ctx, server, shutdown, opts.lanVisitor);

  return {
    server,
    lanVisitor,
    shutdown,
    accounts: ctx.accounts,
    publicDir,
    hookPort,
    herdr,
    signInLink,
    // The building's floors: the castle under it (shared/castle.ts) isn't one.
    floors: () => [...ctx.floors.values()].filter((f) => f.id !== CASTLE_FLOOR),
    projectsDir: () => ctx.building.projectsDir,
    resolvedAgent: resolveCommand(cfg.agentCmd),
  };
}

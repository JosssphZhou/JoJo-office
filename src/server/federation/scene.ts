import { liveTerminals } from '../live-terminal/index.js';
import type { Ctx } from '../office/context.js';
import { floorView } from '../office/views.js';
import { herdrSource } from '../herdr.js';
import type { SceneSnapshot, SceneView, WorkFloor } from '../../shared/federation/protocol.js';
import type { DogState } from '../../shared/dog.js';
import { publicWorker } from '../publisher/security.js';
import { Screen } from '../publisher/frames.js';
const dog = (d: DogState | null): DogState | null =>
  d
    ? {
        name: d.name,
        coat: d.coat,
        breed: d.breed,
        path: d.path,
        speed: d.speed,
        elapsed: d.elapsed,
        act: d.act,
        face: d.face,
        id: d.id,
        coordinated: d.coordinated,
        companions: d.companions?.map((x) => dog(x)!),
      }
    : null;
/** Geometry and appearance are public; tasks, terminal output and paths are a separate stream. */
export function sceneSnapshot(ctx: Ctx): SceneSnapshot {
  const maps = ctx.maps.state();
  return {
    map: {
      pick: maps.pick,
      custom: maps.custom.filter((m) => !!m.config).map((m) => ({ file: m.config!.id + '.json', config: m.config })),
    },
    appearance: { ...ctx.features },
    floors: [...ctx.floors.values()].slice(0, 64).flatMap((floor) => {
      const f = floor.info();
      const v = floorView(ctx, floor);
      const view: SceneView = {
        floor: f.id,
        plan: v.plan,
        decor: v.decor.filter((d) => d.url.startsWith('/assets/')),
        dog: dog(v.dog),
        cat: v.cat
          ? {
              name: v.cat.name,
              path: v.cat.path,
              speed: v.cat.speed,
              elapsed: v.cat.elapsed,
              act: v.cat.act,
              face: v.cat.face,
              fromY: v.cat.fromY,
              toY: v.cat.toY,
            }
          : null,
        ball: v.ball,
        cars: v.cars,
        jukebox: v.jukebox,
        away: v.away
          ? { name: v.away.name, status: { state: v.away.status.state, since: v.away.status.since } }
          : undefined,
        reception: v.reception,
        dice: v.dice,
        guardGreeting: v.guardGreeting,
        castle: v.castle
          ? { machines: v.castle.machines.map((m) => ({ flag: m.flag, side: m.side, online: false })), decisions: [] }
          : undefined,
        owl: null,
      };
      return [
        {
          info: {
            id: f.id,
            name: f.name,
            dir: '',
            palette: f.palette,
            addedBy: '',
            addedAt: 0,
            workers: 0,
            busy: 0,
            waiting: 0,
            people: 0,
            wing: f.wing,
          },
          view,
        },
      ];
    }),
  };
}
/** Observes already-rendered local frames; it never creates a client, pane or terminal controller. */
export class WorkExporter {
  private screens = new Map<string, Screen>();
  private inputs = new Map<string, string>();
  snapshot(ctx: Ctx): WorkFloor[] {
    const source = herdrSource(ctx),
      active = new Set<string>();
    let bytes = 0;
    const floors = [...ctx.floors.values()].slice(0, 64).map((f) => {
      const workers = source
        .workers(f)
        .slice(0, 96)
        .flatMap((w) => {
          const clean = publicWorker(w);
          return clean
            ? [{ ...clean, id: w.id, deskId: w.deskId, ...(w.headLabel ? { headLabel: w.headLabel } : {}) }]
            : [];
        });
      const screens: WorkFloor['screens'] = {};
      for (const w of workers) {
        active.add(w.id);
        const raw = liveTerminals(ctx)?.snapshot(w.id) ?? source.snapshot(w.id);
        let screen = this.screens.get(w.id);
        if (raw && !screen && this.screens.size < 96) {
          screen = new Screen(raw.cols, raw.rows);
          this.screens.set(w.id, screen);
        }
        const completed = screen?.snapshot();
        if (raw && screen && this.inputs.get(w.id) !== JSON.stringify(raw)) {
          this.inputs.set(w.id, JSON.stringify(raw));
          screen.write(raw, true);
        }
        const frame = completed ?? screen?.snapshot();
        if (
          frame &&
          Buffer.byteLength(frame.snapshot) <= 65536 &&
          bytes + Buffer.byteLength(JSON.stringify(frame)) < 1800000
        ) {
          screens[w.id] = frame;
          bytes += Buffer.byteLength(JSON.stringify(frame));
        }
      }
      return { floorId: f.id, workers, screens };
    });
    for (const [id, s] of this.screens)
      if (!active.has(id)) {
        s.dispose();
        this.screens.delete(id);
        this.inputs.delete(id);
      }
    return floors;
  }
  stop() {
    for (const s of this.screens.values()) s.dispose();
    this.screens.clear();
    this.inputs.clear();
  }
}

/** Dynamic pets and cloud-owned toys cannot cause topology revisions. */
export function sceneStructure(scene: SceneSnapshot): string {
  return JSON.stringify({
    map: scene.map,
    appearance: scene.appearance,
    floors: scene.floors.map((f) => ({
      info: f.info,
      plan: f.view.plan,
      decor: f.view.decor,
      castle: f.view.castle,
      owl: f.view.owl ? { id: f.view.owl.workerId, name: f.view.owl.worker.name } : null,
      dog: f.view.dog ? { name: f.view.dog.name, breed: f.view.dog.breed, coat: f.view.dog.coat } : null,
      cat: f.view.cat ? { name: f.view.cat.name } : null,
    })),
  });
}

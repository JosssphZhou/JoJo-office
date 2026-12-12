import { planOf } from '../../shared/maps/index.js';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import path from 'node:path';
import type { SceneSnapshot, SceneView } from '../../shared/federation/protocol.js';
import { NO_FEATURES } from '../../shared/features.js';
import type { FloorView, FloorInfo } from '../../shared/protocol.js';
import type { VisitorCtx } from '../visitor/context.js';
import { VisitorFloor } from '../visitor/floor.js';
import { cleanPlan } from '../../shared/floorplan.js';
const viewKeys = [
  'castle',
  'owl',
  'decor',
  'dog',
  'cat',
  'ball',
  'cars',
  'jukebox',
  'away',
  'reception',
  'dice',
  'guardGreeting',
] as const;
const privateKeys = new Set([
  'workers',
  'task',
  'tasks',
  'title',
  'topic',
  'headLabel',
  'staff',
  'prompt',
  'terminal',
  'snapshot',
  'screens',
  'worktree',
  'repos',
  'repo',
  'branch',
  'dir',
  'activity',
  'feeling',
]);
const text = (v: unknown, n = 128) => (typeof v === 'string' ? v.slice(0, n) : '');
/** Scene transport never persists terminal/work payloads, even if nested in a scene field. */
export function publicSceneValue(value: unknown, depth = 0): unknown {
  if (depth > 16) throw Error('Scene nesting limit');
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'string') return value.slice(0, 4096);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw Error('Invalid scene number');
    return value;
  }
  if (Array.isArray(value)) {
    if (value.length > 2048) throw Error('Scene array limit');
    return value.map((v) => publicSceneValue(v, depth + 1));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value)) {
      if (privateKeys.has(key) || key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      out[key] = publicSceneValue(v, depth + 1);
    }
    return out;
  }
  return undefined;
}
export function sceneSnapshot(raw: unknown): SceneSnapshot {
  if (!raw || typeof raw !== 'object' || Buffer.byteLength(JSON.stringify(raw)) > 1500000) throw Error('Invalid scene');
  const s = raw as SceneSnapshot;
  if (
    !Array.isArray(s.floors) ||
    !s.floors.length ||
    s.floors.length > 64 ||
    !s.map ||
    typeof s.map.pick !== 'string' ||
    !Array.isArray(s.map.custom)
  )
    throw Error('Invalid scene');
  const ids = new Set<string>();
  const floors = s.floors.map((f) => {
    const id = text(f?.info?.id);
    if (!id || /[\\/]/.test(id) || id === '.' || id === '..' || ids.has(id) || !f.view?.plan || f.view.floor !== id)
      throw Error('Invalid scene floor');
    ids.add(id);
    const info: FloorInfo = {
      id,
      name: text(f.info.name),
      dir: '',
      palette: Number(f.info.palette) || 0,
      addedBy: 'federation',
      addedAt: 0,
      workers: 0,
      busy: 0,
      waiting: 0,
      people: 0,
      wing: Number(f.view.plan.wing) || 0,
    };
    const plan = cleanPlan(f.view.plan),
      t = f.view.plan.table;
    if (t) {
      if (!Number.isInteger(t.sides) || t.sides < 0 || t.sides > 60 || typeof t.head !== 'boolean')
        throw Error('Invalid table');
      plan.table = { sides: t.sides, head: t.head };
      for (const key of ['counselor', 'wardrobe', 'dice'] as const)
        if (typeof t[key] === 'boolean') plan.table[key] = t[key];
    }
    const view = { floor: id, plan } as SceneView;
    for (const key of viewKeys)
      if (f.view[key] !== undefined) (view as unknown as Record<string, unknown>)[key] = publicSceneValue(f.view[key]);
    if (view.castle)
      view.castle = {
        machines: Array.isArray(view.castle.machines)
          ? view.castle.machines.map((m) => ({ flag: m.flag, side: m.side, online: false }))
          : [],
        decisions: [],
      };
    if (view.owl)
      view.owl = {
        workerId: text(view.owl.workerId),
        worker: {
          id: text(view.owl.worker.id),
          name: text(view.owl.worker.name, 64),
          kind: 'agent',
          deskId: text(view.owl.worker.deskId),
          color: text(view.owl.worker.color),
          status: 'idle',
          acked: true,
          createdBy: '',
          createdAt: 0,
          cols: 0,
          rows: 0,
          viewers: [],
          viewerIds: [],
        },
        waiting: false,
        trip: null,
      };
    return { info, view };
  });
  const appearance = { ...NO_FEATURES };
  for (const key of Object.keys(appearance) as (keyof typeof appearance)[]) {
    const v = s.appearance?.[key];
    if (typeof v === typeof appearance[key])
      (appearance as unknown as Record<string, unknown>)[key] = typeof v === 'string' ? text(v, 64) : v;
  }
  return { floors, map: publicSceneValue(s.map) as SceneSnapshot['map'], appearance };
}
export class SceneState {
  value?: SceneSnapshot;
  private installed = new Map<string, string>();
  constructor(private dir: string) {
    const file = path.join(dir, 'scene.json');
    if (existsSync(file)) this.value = sceneSnapshot(JSON.parse(readFileSync(file, 'utf8')));
  }
  version() {
    return this.value
      ? createHash('sha256')
          .update(
            JSON.stringify({
              map: this.value.map,
              appearance: this.value.appearance,
              floors: this.value.floors.map(({ info, view }) => ({
                id: info.id,
                name: info.name,
                palette: info.palette,
                plan: view.plan,
                decor: view.decor,
                castle: view.castle,
                owl: view.owl ? { id: view.owl.workerId, name: view.owl.worker.name } : null,
                dog: view.dog ? { name: view.dog.name, breed: view.dog.breed, coat: view.dog.coat } : null,
                cat: view.cat ? { name: view.cat.name } : null,
              })),
            }),
          )
          .digest('hex')
          .slice(0, 24)
      : '';
  }
  defs() {
    return (
      this.value?.floors.map(({ info }) => ({
        id: info.id,
        name: info.name,
        palette: info.palette,
        key: '',
        firstPr: 0,
        slow: 1,
      })) ?? []
    );
  }
  view(id: string | undefined, base: FloorView): FloorView {
    const view = this.value?.floors.find((f) => f.info.id === id)?.view;
    if (!view) return base;
    const { ball, cars, jukebox, dice, ...appearance } = structuredClone(view);
    return { ...base, ...appearance };
  }
  save(raw: unknown, ctx: VisitorCtx) {
    this.value = sceneSnapshot(raw);
    const file = path.join(this.dir, 'scene.json');
    writeFileSync(file + '.tmp', JSON.stringify(this.value), { mode: 0o600 });
    renameSync(file + '.tmp', file);
    this.install(ctx);
  }
  ambient(raw: unknown, ctx: VisitorCtx) {
    if (!Array.isArray(raw) || raw.length > 64) throw Error('Invalid ambient scene');
    for (const item of raw) {
      if (!item || typeof item !== 'object' || typeof item.floorId !== 'string') throw Error('Invalid ambient floor');
      const floor = this.value?.floors.find((f) => f.info.id === item.floorId);
      if (!floor) continue;
      for (const key of ['dog', 'cat', 'away'] as const)
        if (Object.hasOwn(item, key)) {
          const value = publicSceneValue(item[key]);
          (floor.view as unknown as Record<string, unknown>)[key] = value;
          if (key === 'dog' && value)
            ctx.toFloor({ id: item.floorId }, { t: 'dog', dog: value as NonNullable<SceneView['dog']> });
          else if (key === 'cat' && value)
            ctx.toFloor({ id: item.floorId }, { t: 'cat', cat: value as NonNullable<SceneView['cat']> });
          else if (key === 'away' && value)
            ctx.toFloor({ id: item.floorId }, { t: 'away', ...((value ?? {}) as NonNullable<SceneView['away']>) });
        }
    }
  }
  install(ctx: VisitorCtx) {
    ctx.maps = { plan: () => planOf(this.value?.map.pick, this.value?.map.custom) };
    const present = new Set(this.defs().map((d) => d.id)),
      changed = new Set<string>();
    for (const [id, floor] of ctx.floors)
      if (!present.has(id)) {
        floor.shutdown();
        ctx.floors.delete(id);
        this.installed.delete(id);
        changed.add(id);
      }
    for (const def of this.defs()) {
      const view = this.value!.floors.find((f) => f.info.id === def.id)!.view,
        signature = JSON.stringify(view.plan);
      if (this.installed.get(def.id) === signature && ctx.floors.has(def.id)) {
        Object.assign(ctx.floors.get(def.id)!.def, { name: def.name, palette: def.palette });
        continue;
      }
      ctx.floors.get(def.id)?.shutdown();
      const floor = new VisitorFloor(
        def,
        this.dir,
        {
          workers: () => ctx.director.workers(def.id, 'en'),
          peers: () => [...ctx.clients.values()].filter((c) => c.peer.floor === def.id).map((c) => c.peer),
          emit: (msg) => ctx.toFloor(floor, msg),
        },
        view.plan.table ?? { sides: 0, head: false },
        view.plan,
      );
      floor.dog.stop();
      floor.cat.stop();
      ctx.floors.set(def.id, floor);
      this.installed.set(def.id, signature);
      changed.add(def.id);
    }
    for (const c of ctx.clients.values())
      if (changed.has(c.peer.floor ?? '') || (!ctx.floors.has(c.peer.floor ?? '') && c.peer.floor !== '@roof')) {
        const current = ctx.floors.get(c.peer.floor ?? '') ?? ctx.floors.values().next().value;
        if (current) ctx.goToFloor(c, current, { x: c.peer.x, y: c.peer.y, z: c.peer.z, rotY: c.peer.rotY }, true);
      }
    ctx.floorsChanged();
  }
}

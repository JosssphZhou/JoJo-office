// A floor of the visitor office: the pets, the ball, the cars and the jukebox, which are the office's
// own (server/dog.ts and friends), and nothing else. A floor of the real office (server/floor.ts) also
// holds a project's checkout, its workers' terminals, GitHub and the task queue; none of that is made here.
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { Cat } from '../cat.js';
import { Court } from '../court.js';
import { Dog } from '../dog.js';
import { Garage } from '../garage.js';
import { Jukebox } from '../jukebox.js';
import type { FloorPlan } from '../../shared/floorplan.js';
import type { TableLayout } from '../../shared/long-table.js';
import { wardrobeShape } from '../../shared/wardrobe-room.js';
import { diceTable } from '../../shared/dice.js';
import type { FloorInfo, PeerInfo, ServerMsg, WorkerInfo } from '../../shared/protocol.js';
import type { DemoFloor } from './demo/cast.js';

export interface FloorEnv {
  /** The demo employees on this floor (the pets keep them company). */
  workers(): WorkerInfo[];
  /** Who is on this floor now. */
  peers(): PeerInfo[];
  /** To everyone on this floor. */
  emit(msg: ServerMsg): void;
}

export class VisitorFloor {
  readonly id: string;
  readonly dog: Dog;
  readonly cat: Cat;
  readonly court = new Court();
  readonly garage = new Garage();
  readonly jukebox: Jukebox;
  /** Every demo floor seats its team at a long table, as a herdr project's floor does (see shared/long-table.ts). Nobody builds it out or hangs signs in it. */
  readonly plan: { wing: number; state(): FloorPlan };
  private readonly addedAt = Date.now();

  constructor(
    readonly def: DemoFloor,
    /** Where this floor's toys keep what they remember (the visitor office's own folder, see server.ts). */
    stateDir: string,
    env: FloorEnv,
    /** The table for its team (demo/director.ts): the cast doesn't change, so neither does the table. */
    table: TableLayout,
    suppliedPlan?: FloorPlan,
  ) {
    table = diceTable(def.id, table);
    this.id = def.id;
    this.plan = suppliedPlan ? { wing: suppliedPlan.wing, state: () => structuredClone(suppliedPlan) } : { wing: 0, state: () => ({ wing: 0, labels: {}, table: { ...table } }) };
    const dir = path.join(stateDir, def.id);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    // The pets find their way round the table, and in a lobby that seats nobody, round the dressing room.
    const shape = wardrobeShape(suppliedPlan ? (suppliedPlan.table ?? suppliedPlan.wing) : table, def.id);
    this.cat = new Cat(def.id, { workers: env.workers, people: env.peers, send: (cat) => env.emit({ t: 'cat', cat }), wing: () => shape });
    this.dog = new Dog(def.id, dir, { workers: env.workers, people: env.peers, send: (dog) => env.emit({ t: 'dog', dog }), wing: () => shape });
    this.jukebox = new Jukebox(dir);
  }

  /** The elevator's line for this floor. Nothing about it is a place on this machine. */
  info(counts: { workers: number; busy: number; waiting: number }, people: number): FloorInfo {
    return { id: this.id, name: this.def.name, dir: '', palette: this.def.palette, addedBy: 'herdr', addedAt: this.addedAt, ...counts, people, wing: 0 };
  }

  shutdown() {
    this.dog.stop();
    this.cat.stop();
  }
}

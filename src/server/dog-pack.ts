// Personal companions live only in the lobby. This module is wired by Floor, never by the visitor server.
import { PackMotion } from './dog-pack-motion.js';
import { PackFetch } from './dog-pack-fetch.js';
import { packCenter, packRestSpot } from './dog-pack-places.js';
import { PACK_STEP_MS } from '../shared/dog-body.js';
import { legSeconds, type DogState, type DogPackId } from '../shared/dog.js';
import { nearestWalkable, route, type Pt } from '../shared/nav.js';
import type { FloorShape } from '../shared/long-table.js';
import type { PeerInfo } from '../shared/protocol.js';
import type { PetFeeling, DogOrderAct } from '../shared/petmood.js';
import { companionFeeling } from './petmood/pack.js';
import { lapPoints, type PetOrder } from './petmood/order.js';
import type { Court } from './court.js';
import type { Dog, DogCompanions } from './dog.js';

interface Env {
  people(): PeerInfo[];
  wing(): FloorShape;
  court: Court;
  ballChanged(): void;
}
interface Companion { id: DogPackId; state: DogState; start: number; petUntil: number; lastPet: number }
type Activity = 'chase' | 'sniff' | 'rest' | 'nap' | 'ball' | 'wander';
const DAYS: Activity[] = ['chase', 'sniff', 'rest', 'nap', 'ball', 'wander'];
const HOLD: Record<Activity, number> = { chase: 22, sniff: 10, rest: 25, nap: 22, ball: 30, wander: 16 };

/** An explicit factory keeps private pets out of the visitor import tree, even with the env flag set. */
export function createDogPack(lead: Dog, floorId: string, env: Env, enabled = false): DogPack | undefined {
  if (!enabled || floorId !== 'herdr-all') return undefined;
  return new DogPack(lead, floorId, env);
}

export class DogPack implements DogCompanions {
  private dogs: Companion[];
  private timer: NodeJS.Timeout;
  private next = Date.now() + 6500;
  private phase = -1;
  private activity: Activity = 'rest';
  private lastBark = '';
  private feeling?: PetFeeling;
  private motion: PackMotion;
  private fetch: PackFetch;
  private moving: NodeJS.Timeout;

  constructor(private lead: Dog, private floorId: string, private env: Env) {
    const now = Date.now();
    const center = packCenter();
    this.dogs = ([['dajiao', '大脚', 'golden', 0], ['boluo', '菠萝', 'mameshiba', 1]] as const).map(([id, name, breed, coat], i) => ({
      id, start: now, petUntil: 0, lastPet: 0,
      state: { name, breed, coat, path: [packRestSpot(center, i)], speed: 0, act: 'lie', elapsed: 0, activity: '一起趴着' },
    }));
    this.motion = new PackMotion([lead.rawView(), ...this.dogs.map(d=>d.state)], env.wing);
    this.fetch = new PackFetch(this.motion, env, () => this.lead.social(this.lead.here(), 'stand', 60_000));
    this.moving = setInterval(() => this.move(), PACK_STEP_MS);
    this.moving.unref();
    this.timer = setInterval(() => this.tick(), 1000);
    this.timer.unref();
  }

  private move() {
    const raw = this.lead.rawView();
    const states = [raw, ...this.dogs.map(d=>d.state)];
    // Called by name, 不理 drops the ball and comes.
    const available = raw.act !== 'bark' && !this.lead.answering && !(raw.petBy && raw.elapsed < 2600) && this.dogs.every(d=>Date.now()>=d.petUntil);
    const play = this.fetch.tick(available, this.activity === 'ball');
    if (this.motion.step(states, play.targets, play.leader)) this.notify();
  }

  view(): DogState[] {
    return this.dogs.map((d, i) => ({ ...this.motion.pose(i+1), id: d.id, feeling: d.state.feeling }));
  }
  pose(state: DogState) { return this.motion.pose(0, { ...state, activity: this.motion.bodies[0].state.activity }); }
  stop() { clearInterval(this.timer); clearInterval(this.moving); this.fetch.stop(); }
  setFeeling(feeling?: PetFeeling) {
    this.feeling = feeling;
    for (const d of this.dogs) d.state.feeling = companionFeeling(d.id, feeling);
  }
  direct(order: PetOrder<DogOrderAct>) {
    const end = this.lead.rawView().path.at(-1)!;
    let travel = 0;
    this.activity = 'rest';
    this.dogs.forEach((d, i) => {
      if (Date.now() < d.petUntil) return;
      const at = this.motion.spot(i + 1, packRestSpot(end, i));
      if (order.act === 'zoom') {
        const laps = lapPoints(nearestWalkable(at, this.env.wing()), this.env.wing());
        this.go(d, [...route(this.here(d), at, this.env.wing()), ...laps], 2.8, 'wag', '玩耍');
      } else {
        const words = { stand: '站着', sit: '坐着', lie: '趴着', nap: '睡觉', sniff: '闻闻', wag: '摇尾巴', bark: '陪不理等候' };
        this.walk(d, at, order.act === 'bark' ? 'sit' : order.act, words[order.act], order.hurry ? 2.6 : 1.3);
      }
      travel = Math.max(travel, legSeconds(d.state) * 1000);
    });
    this.next = Date.now() + travel + order.holdMs;
    this.notify();
  }

  pet(id: string, by: PeerInfo): boolean {
    const d = this.dogs.find((d) => d.id === id);
    if (!d || by.floor !== this.floorId || by.y < -.5 || by.y > 1) return false;
    const at = this.here(d);
    const now = Date.now();
    if (now - d.lastPet < 400 || Math.hypot(by.x - at[0], by.z - at[1]) > 3.5) return false;
    d.lastPet = now;
    d.petUntil = now + 3000;
    this.go(d, [at], 0, 'wag', '摇尾巴', { petBy: by.name, petAt: now, face: Math.atan2(by.x - at[0], by.z - at[1]) });
    this.lead.publish();
    return true;
  }
  private here(d: Companion): Pt {
    return this.motion.here(this.dogs.indexOf(d)+1);
  }
  private go(d: Companion, path: Pt[], speed: number, act: DogState['act'], activity: string, extra: Partial<DogState> = {}) {
    d.start = Date.now();
    d.state = { name: d.state.name, breed: d.state.breed, coat: d.state.coat, path, speed, act, activity,
      elapsed: 0, feeling: companionFeeling(d.id, this.feeling), ...extra };
  }
  private walk(d: Companion, to: Pt, act: DogState['act'], activity: string, speed = 1.3, extra: Partial<DogState> = {}) {
    this.go(d, route(this.here(d), nearestWalkable(to, this.env.wing()), this.env.wing()), speed, act, activity, extra);
  }
  private notify() { this.lead.publish(); }

  private tick() {
    const now = Date.now();
    const lead = this.lead.view();
    // 不理's call always takes precedence; companions sometimes sit beside the same desk.
    if (lead.act === 'bark' && lead.workerId && lead.workerId !== this.lastBark) {
      this.lastBark = lead.workerId;
      this.activity = 'rest';
      const end = lead.path.at(-1)!;
      this.dogs.forEach((d, i) => {
        if (now >= d.petUntil && Math.random() < (i ? .4 : .8)) this.walk(d, [end[0] + (i ? -1 : 1), end[1] + .5], 'sit', '陪不理等候', 2.6);
      });
      this.next = now + 12_000;
      this.notify();
      return;
    }
    if (lead.act !== 'bark') this.lastBark = '';
    for (const d of this.dogs) {
      if (d.petUntil && now >= d.petUntil) {
        d.petUntil = 0;
        const person = this.env.people().find((p) => p.name === d.state.petBy && p.y < .5);
        if (person && (d.id === 'dajiao' || Math.random() < .25)) this.walk(d, [person.x + .8, person.z + .8], 'wag', '陪着你', 1.5, { following: person.id });
        else { const center = packCenter(); this.walk(d, [center[0] + .5 + Math.random()*2, center[1]], 'sniff', '闻闻'); }
        this.notify();
      }
    }
    if (this.fetch.busy) return;
    if (now >= this.next) {
      this.activity = DAYS[++this.phase % DAYS.length];
      this.next = now + HOLD[this.activity] * 1000;
      this.plan();
      this.notify();
    }

  }

  private plan() {
    const active = this.dogs.filter((d) => Date.now() >= d.petUntil);
    const wing = this.env.wing();
    const center = packCenter();
    const sleepy = this.feeling?.mood === 'sleepy';
    if (sleepy) this.activity = 'nap';
    const act = this.activity;
    if (act === 'chase') {
      const loop = lapPoints(center, wing, 3, 2);
      this.lead.social(center, 'zoom', 18_000);
      active.forEach((d, i) => {
        const ring = loop.slice(i * 2);
        if (ring.length) this.go(d, [...route(this.here(d), ring[0], wing), ...ring.slice(1)], 2.8 + i*.2, 'wag', '追着玩');
      });
    } else if (act === 'rest' || act === 'nap') {
      const rest = act === 'nap' ? 'nap' : 'lie';
      this.lead.social(center, rest, 20_000);
      active.forEach(d => this.walk(d, this.motion.spot(this.dogs.indexOf(d) + 1, packRestSpot(center, this.dogs.indexOf(d))), rest, act === 'nap' ? '睡觉' : '一起趴着'));
    } else if (act === 'sniff') {
      const at = this.lead.here();
      this.lead.social(at, 'sniff', 8000);
      active.forEach((d, i) => this.walk(d, [at[0]+(i ? 1.4 : -1.8),at[1]+.5], 'sniff', '闻闻朋友', 1.1, { face: i ? Math.PI/2 : -Math.PI/2 }));
    } else if (act === 'wander') {
      active.forEach((d, i) => {
        const person = this.env.people().find((p) => p.y < .5);
        const to: Pt = !i && person ? [person.x+.8,person.z+.8] : [center[0]-1.5+Math.random()*4,center[1]-3+Math.random()*4];
        this.walk(d,to,'sniff', !i && person ? '陪着你' : '溜达');
      });
    }
  }

}

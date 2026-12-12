import { dogAt, type DogState } from '../shared/dog.js';
import { DOG_RADII, PACK_STEP_MS } from '../shared/dog-body.js';
import { officeNav, type Pt, type NavGrid } from '../shared/nav.js';
import type { FloorShape } from '../shared/long-table.js';
import { packCenter } from './dog-pack-places.js';

const gap = .04;
/** How long a dog keeps to the side it steps aside to, which is also the shortest time between two about-turns. */
const DODGE_MS = 1000;
/** A dog that cannot get any nearer its next corner for this long gives that corner up. */
const STUCK_MS = 1500;
/** A change of direction this large (radians) counts as turning right round. */
const ABOUT = 2;
const turnBetween = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a-b),Math.cos(a-b)));
const distance = (a: Pt, b: Pt) => Math.hypot(a[0]-b[0],a[1]-b[1]);
interface Body { at: Pt; from: Pt; radius: number; state: DogState; intent?: Pt[]; way: Pt[]; nav: NavGrid; face: number; restGoal?: Pt; dodge: number; dodgeUntil: number; turnedAt: number; blocked: number }
/** A shared clock and swept segments prevent crossings between broadcasts as well as at their ends. */
export class PackMotion {
  bodies: Body[];
  private start = Date.now();
  /** What the page was last told of each dog: on its way, held up on it, or there. */
  private seen: string[] = [];
  constructor(states: DogState[], private wing: () => FloorShape) {
    this.bodies = [];
    const center = packCenter();
    for (const state of states) {
      const radius=DOG_RADII[state.breed], nav=officeNav(wing(),radius+.25);
      const p=dogAt(state,state.elapsed/1000);
      // Never spawn in a clear cell trapped between the coffee table and a beanbag. Approach
      // the requested lounge slot from its open aisle with this dog's own body clearance.
      const entry=nav.nearestWalkable([center[0]-5,center[1]+3]);
      const reachable=nav.route(entry,[p.x,p.z],true).at(-1)!;
      const at=this.free(reachable,radius,nav,-1,entry);
      this.bodies.push({at,from:at,radius,nav,state,way:[],face:p.heading,dodge:0,dodgeUntil:0,turnedAt:0,blocked:0});
    }
  }
  private free(p: Pt, radius: number, nav: NavGrid, self = -1, entry?: Pt, reserve = false, claimed = new Map<number,Pt>()): Pt {
    // A slot must remain reachable after the earlier dog has settled there, not merely have
    // enough space at its centre. Otherwise two safe slots can seal the same narrow corner.
    const occupied=claimed.size ? [] : this.bodies.flatMap((body,i)=>i===self ? [] :
      [[body.at[0],body.at[1],radius+body.radius+gap] as [number,number,number]]);
    occupied.push(...[...claimed].map(([i,at])=>[at[0],at[1],radius+this.bodies[i].radius+gap] as [number,number,number]));
    nav=nav.avoiding(occupied);
    const near=nav.nearestWalkable(p);
    for(let ring=0;ring<30;ring++) for(let k=0;k<24;k++) {
      const a=k*Math.PI/12, r=ring*.25;
      const at: Pt=[near[0]+Math.cos(a)*r,near[1]+Math.sin(a)*r];
      if(nav.walkable(...at) && !this.bodies.some((b,i)=>i!==self &&
        (distance(b.at,at)<radius+b.radius+gap || (reserve && b.restGoal && distance(b.restGoal,at)<radius+b.radius+gap) ||
          (claimed.has(i) && distance(claimed.get(i)!,at)<radius+b.radius+gap)))) {
        const from=entry ?? (self >= 0 ? this.bodies[self].at : undefined);
        if(from && distance(nav.route(from,at,true).at(-1)!,at)>.08) continue;
        return at;
      }
    }
    return near;
  }
  /** Use distinct reachable resting and outer-ring spots, even beside furniture. */
  spot(i: number, p: Pt, claimed = new Map<number,Pt>()): Pt { const b=this.bodies[i]; return this.free(p,b.radius,b.nav,i,undefined,false,claimed); }
  here(i: number): Pt {
    const p=dogAt(this.pose(i), (Date.now()-this.start)/1000);
    return [p.x,p.z];
  }
  pose(i: number, state = this.bodies[i].state): DogState {
    const b=this.bodies[i], len=distance(b.from,b.at);
    // Held up on its way (another dog in the way, a dodge it is waiting out): a step that goes nowhere says it has
    // got there, so it says so standing, not lying down or sniffing where it isn't yet.
    const waiting=len<1e-6 && b.way.length>0;
    return {...state,...(waiting ? {act:'stand' as const} : {}),path:[b.from,b.at],speed:len/(PACK_STEP_MS/1000),elapsed:Math.max(0,Date.now()-this.start),face:b.face,coordinated:true,
      ...(state.petAt !== undefined ? { petElapsed: Date.now()-state.petAt } : {})};
  }
  step(states: DogState[], overrides: Map<number, {to: Pt; speed: number; activity: string}> = new Map(), priority = 0) {
    let changed = false;
    const previous=this.bodies.map((_,i)=>this.here(i));
    this.bodies.forEach((b,i)=>{b.from=previous[i];b.at=previous[i];b.nav=officeNav(this.wing(),b.radius+.25);});
    const order=[priority,...this.bodies.map((_,i)=>i).filter(i=>i!==priority)];
    for(const i of order) {
      const b=this.bodies[i], state=states[i], override=overrides.get(i);
      if(override || b.intent!==state.path) {
        b.intent=state.path;
        // Re-route ordinary legs for this body, rather than visiting corners calculated for the
        // single small dog. Preserve repeated lap points so zooming still follows its full loop.
        const laps=state.path.some((p,k)=>k>1 && state.path.slice(1,k).some(q=>distance(p,q)<.01));
        let pts=override ? [override.to] : laps ? state.path.slice(1) : [state.path.at(-1)!];
        b.restGoal=undefined;
        if(!override && !laps && ['lie','nap','sit','stand'].includes(state.act)) {
          b.restGoal=this.free(pts[0],b.radius,b.nav,i,undefined,true);
          pts=[b.restGoal];
        }
        b.way=[];
        const navigation=b.nav.avoiding(this.bodies.flatMap((other,j)=>j===i ? [] :
          [[other.at[0],other.at[1],b.radius+other.radius+gap] as [number,number,number]]));
        let from=b.at;
        for(const p of pts) { const end=navigation.nearestWalkable(p); b.way.push(...navigation.route(from,end,true).slice(1));from=b.way.at(-1)??from; }
      }
      const next: DogState = override ? {...state,activity:override.activity,act:'wag'} : state;
      changed ||= (['name','breed','coat','act','activity','petBy','petAt','feeling'] as const).some(key=>next[key]!==b.state[key]);
      b.state=next;
      if(!override && b.way.length) {
        // Dogs may settle or run across a route picked before they got there. Steering at that
        // stale corner leaves two dogs nose to nose, dodging left and right on alternate ticks.
        // Go round their current bodies instead; rest legs simply re-route to their goal.
        const navigation=b.nav.avoiding(this.bodies.flatMap((other,j)=>j===i ? [] :
          [[other.at[0],other.at[1],b.radius+other.radius+gap] as [number,number,number]]));
        if(!navigation.clearLine(b.at,b.way[0])) {
          if(b.restGoal) b.way=navigation.route(b.at,b.restGoal,true).slice(1);
          else {
            const detour=navigation.route(b.at,b.way[0],true).slice(1);
            if(detour.length>1 && distance(detour.at(-1)!,b.way[0])<.3) b.way=[...detour.slice(0,-1),...b.way];
          }
        }
      }
      while(b.way.length && distance(b.at,b.way[0])<.08) b.way.shift();
      // A nav corner can lie inside a dog that has just stopped with the ball. Aim beyond that
      // corner when the floor is clear; swept body checks still steer the whole step around it.
      while(b.way.length>1 && b.nav.clearLine(b.at,b.way[1]) &&
        this.bodies.some((other,j)=>j!==i && distance(b.way[0],other.at)<b.radius+other.radius+gap)) b.way.shift();
      const target=b.way[0];
      if(!target) {b.face=state.face??b.face;continue;}
      const speed=override?.speed??state.speed, len=Math.min(speed*PACK_STEP_MS/1000,distance(b.at,target));
      const angle=Math.atan2(target[0]-b.at[0],target[1]-b.at[1]);
      // A dog squeezing past another keeps to the side it picked, never steps backwards, and turns
      // right round at most once a second. Choosing afresh every tick made it step left, right and
      // back by turns, showing its face and its back on alternate frames almost on the spot.
      const now=Date.now(), side=now<b.dodgeUntil ? b.dodge : 0, near=distance(b.at,target);
      let best: Pt|undefined, score=Infinity, chosen=0;
      for(const turn of [0,.35,-.35,.7,-.7,1.05,-1.05,1.4,-1.4]) {
        if(side && turn*side<0) continue;
        if(now-b.turnedAt<DODGE_MS && turnBetween(angle+turn,b.face)>ABOUT) continue;
        const p: Pt=[b.at[0]+Math.sin(angle+turn)*len,b.at[1]+Math.cos(angle+turn)*len];
        if(!b.nav.clearLine(b.at,p)) continue;
        if(this.bodies.some((other,j)=>j!==i && swept(b.from,p,other.from,other.at)<b.radius+other.radius+gap)) continue;
        const cost=distance(p,target)+Math.abs(turn)*.005;
        if(cost<score) {best=p;score=cost;chosen=turn;}
      }
      if(best && near-score>len*.5) {b.dodgeUntil=0;b.blocked=0;}
      else {
        if(best && !side) {b.dodge=Math.sign(chosen)||1;b.dodgeUntil=now+DODGE_MS;}
        // Wedged against another dog: give up this corner rather than shuffle at it. A dog on its
        // way to rest simply settles where it is.
        b.blocked||=now;
        if(now-b.blocked>STUCK_MS) {b.blocked=0;b.way.shift();if(!b.way.length) b.face=state.face??b.face;continue;}
      }
      if(!best || !len) continue;
      const face=Math.atan2(best[0]-b.at[0],best[1]-b.at[1]);
      if(turnBetween(face,b.face)>ABOUT) b.turnedAt=now;
      b.face=face;b.at=best;
    }
    this.start=Date.now();
    // A dog stopping, or giving up the spot it was held up on the way to, is news even when nothing else changed:
    // the page keeps a dog that is on its way going between two steps, so it would run on the spot where it stopped.
    const seen=this.bodies.map(b=>distance(b.from,b.at)>1e-6 ? 'going' : b.way.length ? 'waiting' : 'there');
    const news=seen.some((s,i)=>s!==this.seen[i]);
    this.seen=seen;
    return changed || news || seen.includes('going');
  }
}
/** Minimum distance of two linearly interpolated positions over the complete tick. */
function swept(a: Pt,b: Pt,c: Pt,d: Pt) {
  const x=a[0]-c[0], z=a[1]-c[1], vx=b[0]-a[0]-d[0]+c[0], vz=b[1]-a[1]-d[1]+c[1];
  const t=Math.max(0,Math.min(1,-(x*vx+z*vz)/(vx*vx+vz*vz||1)));
  return Math.hypot(x+vx*t,z+vz*t);
}

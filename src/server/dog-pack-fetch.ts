import { packBallAt, packNudge } from './dog-pack-ball.js';
import { PackMotion } from './dog-pack-motion.js';
import type { Court } from './court.js';
import type { PeerInfo } from '../shared/protocol.js';
import type { FloorShape } from '../shared/long-table.js';
import type { Pt } from '../shared/nav.js';
import { BALL } from '../shared/hoop.js';

interface Env { court: Court; people(): PeerInfo[]; wing(): FloorShape; ballChanged(): void }
type Target = {to: Pt; speed: number; activity: string};
const dist=(a: Pt,b: Pt)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
/** One race owns the existing floor ball. Human hands, pats and work calls cancel it. */
export class PackFetch {
  private race?: {at: Pt; by?: string; winner: number; stage: 'race'|'circle'|'return'; until: number; trails: Pt[]; waiting?: Map<number,Pt>; caught?: number};
  private handled='';
  private cooldown=0;
  get busy() {return !!this.race;}
  constructor(private motion: PackMotion,private env: Env,private holdLead:()=>boolean) {}
  stop() {
    const holder=this.env.court.state().holder;
    if(holder?.startsWith('dog-pack-')) {
      const i=holder==='dog-pack-buli'?0:holder==='dog-pack-dajiao'?1:2;
      const at=this.motion.here(i);
      this.env.court.throw(holder,{x:at[0],z:at[1],y:BALL.r+.02,vx:0,vy:0,vz:0});
      this.env.ballChanged();
    }
    this.race=undefined;
  }
  tick(available: boolean, play: boolean) {
    const targets=new Map<number,Target>();
    const state=this.env.court.state(), now=Date.now();
    if(!available || (state.holder && !state.holder.startsWith('dog-pack-'))) {this.stop();return {targets,leader:0};}
    if(!this.race && now>=this.cooldown) {
      const at=packBallAt(state), key=state.shot ? `${state.shot.by}:${state.shot.x}:${state.shot.z}:${Math.round(now-state.shot.elapsed)}` : 'home';
      const human=state.shot && !state.shot.by.startsWith('dog-pack-');
      if(at && (play || human) && key!==this.handled && this.motion.bodies.some(b=>dist(b.nav.nearestWalkable(at),at)<b.radius+.2) && this.holdLead()) {
        const winner=this.motion.bodies.map((_,i)=>i).sort((a,b)=>dist(this.motion.here(a),at)-dist(this.motion.here(b),at))[0];
        this.race={at,by:human?state.shot!.by:undefined,winner,stage:'race',until:now+30_000,trails:[]};
        this.handled=key;
      }
    }
    const r=this.race;
    if(!r) return {targets,leader:0};
    if(now>r.until) {this.stop();this.cooldown=now+3000;return {targets,leader:0};}
    if(r.stage==='race') {
      const at=packBallAt(state); if(at) r.at=at;
      // The nearest arrival wins; the other dogs brake outside its full body radius.
      const near=this.motion.bodies.map((_,i)=>i).sort((a,b)=>dist(this.motion.here(a),r.at)-dist(this.motion.here(b),r.at))[0];
      if(dist(this.motion.here(near),r.at)<this.motion.bodies[near].radius+.12) {
        r.winner=near;
        if(this.env.court.take(this.holder(near))) {
          if(!r.by) {
            const nudge=packNudge(r.at,this.env.wing());
            if(nudge) this.env.court.throw(this.holder(near),nudge);
            else this.stop();
            this.env.ballChanged();this.race=undefined;this.cooldown=now+2500;
            return {targets,leader:near};
          }
          r.stage='circle';r.caught=now;r.until=now+12_000;
          const person=this.env.people().find(p=>p.id===r.by), at=this.motion.here(near);
          const a=Math.atan2((person?.x??8)-at[0],(person?.z??6)-at[1]);
          r.waiting=new Map();
          const claimed=new Map<number,Pt>([[near,at]]);
          let side=-1;
          this.motion.bodies.forEach((b,i)=>{if(i===near)return;const behind=b.radius+this.motion.bodies[near].radius+.5;
            const spot=this.motion.spot(i,[at[0]-Math.sin(a)*behind+Math.cos(a)*side,at[1]-Math.cos(a)*behind-Math.sin(a)*side],claimed);
            r.waiting!.set(i,spot);claimed.set(i,spot);side=1;});
          this.env.ballChanged();
        }
      }
    } else if(r.stage==='circle' && now-(r.caught??now)>=650 && this.ready(r)) {
      r.stage='return';r.until=now+40_000;
      const start=this.motion.here(r.winner), person=this.env.people().find(p=>p.id===r.by);
      const dx=start[0]-(person?.x??start[0]), dz=start[1]-(person?.z??start[1]+1), len=Math.hypot(dx,dz)||1;
      const behind=this.motion.bodies.reduce((sum,b)=>sum+2*b.radius+.4,0);
      r.trails=[[start[0]+dx/len*behind,start[1]+dz/len*behind],start];
    }
    const winner=r.winner, lead=this.motion.here(winner);
    if(r.stage==='race' || r.stage==='circle') {
      targets.set(winner,{to:r.stage==='race'?r.at:lead,speed:2.6,activity:r.stage==='race'?'抢球':'叼到球'});
      this.motion.bodies.forEach((b,i)=>{
        if(i===winner) return;
        const at=this.motion.here(i), a=Math.atan2(at[0]-r.at[0],at[1]-r.at[1])+(r.stage==='circle'?.15:0);
        const ring=b.radius+this.motion.bodies[winner].radius+.5;
        targets.set(i,{to:r.waiting?.get(i)??this.motion.spot(i,[r.at[0]+Math.sin(a)*ring,r.at[1]+Math.cos(a)*ring]),speed:2.6,activity:'围着球'});
      });
    } else {
      const person=this.env.people().find(p=>p.id===r.by && p.y<.5);
      const destination: Pt=person ? [person.x,person.z] : [15,2];
      const radius=this.motion.bodies[winner].radius;
      const a=Math.atan2(lead[0]-destination[0],lead[1]-destination[1]);
      const foot: Pt=[destination[0]+Math.sin(a)*(radius+.35),destination[1]+Math.cos(a)*(radius+.35)];
      const goal=this.motion.bodies[winner].nav.nearestWalkable(foot);
      targets.set(winner,{to:goal,speed:1.8,activity:'叼回球'});
      if(!r.trails.length || dist(lead,r.trails.at(-1)!)>.08) r.trails.push(lead);
      const followers=this.motion.bodies.map((_,i)=>i).filter(i=>i!==winner);
      let behind=0, previous=winner;
      followers.forEach(i=>{
        behind+=this.motion.bodies[previous].radius+this.motion.bodies[i].radius+.4;
        let left=behind, point=r.trails[0];
        for(let k=r.trails.length-1;k>0;k--) {const len=dist(r.trails[k],r.trails[k-1]);if(left<=len){const f=left/(len||1);point=[r.trails[k][0]+(r.trails[k-1][0]-r.trails[k][0])*f,r.trails[k][1]+(r.trails[k-1][1]-r.trails[k][1])*f];break;} left-=len;}
        // While the leader is turning away from the ball, hold the outer ring until a trail exists.
        if(left>0 && point===r.trails[0]) point=this.motion.here(i);
        targets.set(i,{to:point,speed:1.8,activity:'跟着送球'});previous=i;
      });
      if(dist(lead,goal)<.18) {
        this.env.court.throw(this.holder(winner),{x:goal[0],z:goal[1],y:BALL.r+.02,vx:0,vy:0,vz:0});
        this.env.ballChanged();this.race=undefined;this.cooldown=now+12_000;
      }
    }
    return {targets,leader:winner};
  }
  private ready(r: NonNullable<PackFetch['race']>) {
    if([...r.waiting??[]].some(([i,at])=>dist(this.motion.here(i),at)>.12)) return false;
    const person=this.env.people().find(p=>p.id===r.by && p.y<.5);
    if(!person) return true;
    const to: Pt=[person.x,person.z], leader=dist(this.motion.here(r.winner),to);
    return this.motion.bodies.every((_,i)=>i===r.winner || dist(this.motion.here(i),to)>leader+.35);
  }
  private holder(i: number) {return `dog-pack-${['buli','dajiao','boluo'][i]}`;}
}

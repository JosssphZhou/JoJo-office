import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { dogAt } from '../src/shared/dog.js';
import { Dog } from '../src/server/dog.js';
import { Court } from '../src/server/court.js';
import { createDogPack } from '../src/server/dog-pack.js';
import type { PeerInfo } from '../src/shared/protocol.js';
import { walkable } from '../src/shared/nav.js';
import { SEATING } from '../src/shared/layout.js';
import { OVERVIEW_AREA } from '../src/shared/pets.js';

const radii = { golden: .82, corgi_long: .60, mameshiba: .41 };
function pack(t: test.TestContext, lounge = false) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'] });
  t.mock.method(Math, 'random', () => .5);
  const home = mkdtempSync(path.join(os.tmpdir(), 'dog-spacing-'));
  const person = { id:'thrower', name:'扔球的人', floor:'herdr-all', x:8, y:0, z:6, rotY:Math.PI } as PeerInfo;
  const court = new Court();
  const dog = new Dog('herdr-all', home, { people:()=>[person], workers:()=>[], send:()=>{}, stay:lounge?OVERVIEW_AREA:undefined });
  dog.companions = createDogPack(dog, 'herdr-all', { people:()=>[person], wing:()=>0, court, ballChanged:()=>{} }, true);
  t.after(() => { dog.stop(); rmSync(home, {recursive:true,force:true}); });
  return { dog, court, person };
}
function frame(dog: Dog) {
  const s = dog.view();
  const states = [s, ...s.companions!];
  const poses = states.map(s => dogAt(s,s.elapsed/1000));
  states.forEach((s,i) => {
    assert.ok(walkable(poses[i].x,poses[i].z), `${s.name} outside navigation`);
    for(let j=0;j<i;j++) {
      const r = radii[s.breed as keyof typeof radii]+radii[states[j].breed as keyof typeof radii];
      assert.ok(Math.hypot(poses[i].x-poses[j].x,poses[i].z-poses[j].z)>=r-1e-6, `${s.name} overlaps ${states[j].name} at ${s.elapsed}ms`);
    }
  });
  return {states,poses};
}

test('three dogs race a real human throw without intersecting on any frame; one carries and leads the return', t => {
  const {dog,court,person} = pack(t);
  assert.ok(court.take(person.id));
  assert.ok(court.throw(person.id,{x:8,y:.3,z:4,vx:0,vy:1,vz:-1}));
  const winners = new Set<string>();
  let returned = false, following = 0, waited = false;
  const startFollowers = new Map<number, [number, number]>(), movedFollowers = new Set<number>();
  for(let i=0;i<60*60;i++) {
    t.mock.timers.tick(1000/60);
    const {states,poses} = frame(dog);
    if(states.some(s=>s.activity==='叼到球')) waited=true;
    const carrier = states.findIndex(s=>s.activity==='叼回球');
    if(carrier<0) continue;
    assert.equal(states.filter(s=>s.activity==='叼回球').length,1);
    for(let j=0;j<poses.length;j++) if(j!==carrier) {const start=startFollowers.get(j);if(!start) startFollowers.set(j,[poses[j].x,poses[j].z]);else if(Math.hypot(poses[j].x-start[0],poses[j].z-start[1])>.2) movedFollowers.add(j);}
    winners.add(states[carrier].id ?? 'buli');
    const p=poses[carrier], ahead=Math.hypot(p.x-person.x,p.z-person.z);
    if(ahead>1.3) {
      for(let j=0;j<poses.length;j++) if(j!==carrier) {
        assert.ok(Math.hypot(poses[j].x-person.x,poses[j].z-person.z)>=ahead-.05,'carrier must lead the return');
      }
      following++;
    }
    if(ahead<1.3) returned=true;
  }
  assert.equal(winners.size,1,'exactly one dog wins the throw');
  assert.ok(waited,'the winner waits while the other dogs brake outside the ball');
  assert.ok(following>20,'followers accompany the return');
  assert.ok(returned,'ball reaches the thrower');
  assert.equal(movedFollowers.size,2,'both other dogs actually follow the carrier');
  assert.equal(court.state().holder,undefined,'dog releases the delivered ball');
});

test('three dogs going to the same rest area keep separate bodies, including their approach', t => {
  const {dog}=pack(t);
  const couch=SEATING.find(seat=>seat.id==='couch')!;
  const center: [number,number]=[couch.x+3,couch.z+1];
  assert.ok(dog.direct({act:'lie',to:{at:center},holdMs:25_000,hurry:false,feeling:{mood:'calm',place:'stay',confidence:.9}}));
  for(let i=0;i<60*20;i++) { t.mock.timers.tick(1000/60); frame(dog); }
  const {states,poses}=frame(dog);
  assert.ok(states.every(s=>s.act==='lie'));
  assert.ok(poses.every(p=>!p.moving),'all dogs finish settling');
});

test('dogs settle again after delivery even when another dog has stopped across the original rest route', t => {
  const {dog,court,person}=pack(t,true);
  const couch=SEATING.find(seat=>seat.id==='couch')!;
  const center: [number,number]=[couch.x+3,couch.z+1];
  const companions=dog.companions as any;
  companions.next=300_000;companions.activity='rest';companions.plan();
  dog.social(center,'lie',300_000);
  for(let i=0;i<1000;i++) {t.mock.timers.tick(50);frame(dog);}
  court.take(person.id);court.throw(person.id,{x:8,y:.3,z:4,vx:0,vy:1,vz:-1});
  for(let i=0;i<800 && !court.state().shot?.by.startsWith('dog-pack-');i++) {t.mock.timers.tick(50);frame(dog);}
  assert.ok(court.state().shot?.by.startsWith('dog-pack-'),'ball has been delivered and released');
  dog.direct({act:'lie',to:{at:center},holdMs:120_000,hurry:false,feeling:{mood:'calm',place:'stay',confidence:.9}});
  for(let i=0;i<1000;i++) {t.mock.timers.tick(50);frame(dog);}
  const before=frame(dog);
  for(let i=0;i<20;i++) {t.mock.timers.tick(50);frame(dog);}
  const after=frame(dog);
  assert.ok(after.states.every(s=>s.act==='lie'));
  after.poses.forEach((p,i)=>assert.ok(Math.hypot(p.x-before.poses[i].x,p.z-before.poses[i].z)<.002,'resting dogs must stay still'));
});

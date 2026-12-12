import * as THREE from 'three';
import type { Ctx } from '../../core/context';
import type { Parts } from '../../core/parts';
import { store } from '../../state';
import { contains, overlaps, type Box } from './layout';
import { hudBoxes } from './hud';
import { screenPoint, spriteBox } from './project';
import { makeLabels, disposeLabels, sizeLabels, type Labels } from './art';
import { chooseLabels, LABELS, type Candidate, type Fixed, type Level, type Shift } from './policy';
import { firstBadge } from './first';

/** Fixed anchors, distance levels and one deliberate focus. Uses the existing HUD tick registry. */
export function mountAnchoredLabels(ctx: Ctx, parts: Pick<Parts, 'views' | 'needsYou'>, selected: () => string | undefined) {
  const { camera, canvas, scene, player } = ctx;
  const entries = new Map<string, { key:string; labels:Labels; root:THREE.Object3D }>();
  let previous = new Map<string, Level>();
  let focus: string | undefined;
  let pending: string | undefined;
  let pendingSince = 0;
  const first = firstBadge();
  const pointer = { x: -1, y: -1, over:false };
  window.addEventListener('pointermove', e => {
    const r = canvas.getBoundingClientRect();
    Object.assign(pointer, { x:e.clientX-r.left, y:e.clientY-r.top, over:e.target===canvas });
  });
  document.addEventListener('pointerleave', () => { pointer.over = false; });
  const world = new THREE.Vector3(), head = new THREE.Vector3(), hit = new THREE.Vector3();
  const ray = new THREE.Ray(), solid = new THREE.Box3();
  const shown = (root: THREE.Object3D) => {
    for (let p:THREE.Object3D|null=root; p; p=p.parent) { if (!p.visible) return false; if (p===scene) return true; }
    return false;
  };
  const occluded = (point: THREE.Vector3) => {
    ray.origin.copy(camera.position); ray.direction.copy(point).sub(camera.position);
    const distance = ray.direction.length(); ray.direction.normalize();
    return player.colliders.some(c => {
      // Furniture below a seated head need not hide a label. Walls/upper floors do.
      if (c.top < point.y || c.fence) return false;
      solid.min.set(c.minX, c.bottom ?? 0, c.minZ); solid.max.set(c.maxX,c.top,c.maxZ);
      return !solid.containsPoint(point) && !solid.containsPoint(camera.position) && !!ray.intersectBox(solid,hit) && hit.distanceTo(camera.position)<distance-.05;
    });
  };
  ctx.ticks.add('hud', () => {
    const W=canvas.clientWidth, H=canvas.clientHeight;
    if (!W || !H) return;
    camera.updateMatrixWorld();
    const aim = document.pointerLockElement ? {x:W/2,y:H/2} : pointer.over ? pointer : undefined;
    const candidates:Candidate[]=[];
    const bodies = new Map<string, Box>();
    const protectedHeads: {id:string;box:Fixed}[]=[];
    for (const [id,v] of parts.views.workerViews) {
      const root=v.model.root, w=store.workers.get(id);
      if (!w) continue;
      // These sprites are owned by the original worker feature. Hide, never dispose or edit their geometry.
      const legacyName = root.children.find(c=>c.name==='worker-name');
      for (const s of root.children) if ((s as THREE.Sprite).isSprite && !s.name.startsWith('attached-') && !s.userData.fixedScale) s.visible=false;
      const key=JSON.stringify([w.name,w.nameSource,w.topic,w.title,w.status,w.asking,w.headLabel,w.task,w.pr,w.staff?.stage,w.lost,w.duty]);
      let entry=entries.get(id);
      if (!entry || entry.key!==key || entry.root!==root) {
        if (entry) disposeLabels(entry.labels);
        entry={key,root,labels:makeLabels(w)};
        for (const s of Object.values(entry.labels)) root.add(s);
        entries.set(id,entry);
      }
      for (const s of Object.values(entry.labels)) s.visible=false;
      // Animated source anchor follows the worker's jump/walk. The offset is in the worker's own frame.
      const y=(legacyName?.position.y ?? 1.6)-.22;
      for (const s of Object.values(entry.labels)) s.position.set(0,y,0);
      entry.labels.icon.center.set(.5,0);
      if (!shown(root)) continue;
      root.getWorldPosition(world);
      head.copy(world); head.y+=.95*root.getWorldScale(hit).y;
      if (occluded(head)) continue;
      const distance=document.documentElement.classList.contains('overview')
        ? Math.hypot(world.x-camera.position.x,world.z-camera.position.z)
        : Math.hypot(world.x-player.pos.x,world.z-player.pos.z);
      sizeLabels(entry.labels,camera,W,H);
      const name=spriteBox(entry.labels.name,camera,W,H), icon=spriteBox(entry.labels.icon,camera,W,H), card=spriteBox(entry.labels.card,camera,W,H);
      if (!name || !icon || !card) continue;
      const body=screenPoint(head,camera,W,H);
      if (body) {
        bodies.set(id,{left:body.x-22,top:icon.top,width:44,height:Math.max(32,body.y+20-icon.top)});
        const r=Math.max(8,.16*body.perMetre);
        protectedHeads.push({id,box:{left:body.x-r,top:body.y-r,width:r*2,height:r*2,depth:body.depth}});
      }
      candidates.push({id,distance,depth:body?.depth,asking:w.status==='needs_input',waiting:w.waitingSince??w.createdAt,focus:false,hasName:!!entry.labels.name.userData.copy.name,name,icon,card});
    }
    for (const [id,e] of entries) if (!parts.views.workerViews.has(id)) { disposeLabels(e.labels); entries.delete(id); }
    const now=performance.now();
    const chosen=selected();
    let target = chosen && candidates.some(c=>c.id===chosen) ? chosen : undefined;
    if (!target && aim) {
      const keep=focus && bodies.get(focus);
      if (keep && contains(keep,aim.x,aim.y,14)) target=focus;
      else target=candidates.filter(c=>c.distance<=LABELS.focus && bodies.has(c.id) && contains(bodies.get(c.id)!,aim.x,aim.y,4))
        .sort((a,b)=>a.distance-b.distance)[0]?.id;
    }
    if (target!==pending) {pending=target;pendingSince=now;}
    if (chosen===target && chosen || now-pendingSince>=(target?180:320)) focus=target;
    for (const c of candidates) c.focus=c.id===focus;
    // No label can be displaced onto the face of an employee nearer the camera; a face behind is already hidden by this one. Its own anchor sits above its antenna.
    const panels=hudBoxes(canvas);
    // The local player's own name must not float through a menu either. Restore only labels hidden here.
    for (const child of ctx.me.root.children) {
      const s=child as THREE.Sprite;
      if (!s.isSprite || (!s.visible && !s.userData.labelHudHidden)) continue;
      const box=spriteBox(s,camera,W,H);
      s.userData.labelHudHidden=!!box && panels.some(p=>overlaps(box,p,4));
      s.visible=!s.userData.labelHudHidden;
    }
    const fixed=[...panels,...protectedHeads.map(h=>h.box)];
    const shifts=new Map<string,Shift>();
    previous=chooseLabels(candidates,previous,fixed,{left:8,top:8,width:W-16,height:H-16},shifts);
    for (const [id,level] of previous) entries.get(id)!.labels[level].visible=true;
    // A raised hand stepping off a face farther back moves on the screen only; its anchor stays over its owner.
    for (const [id,step] of shifts) {
      const icon=candidates.find(c=>c.id===id)!.icon, s=entries.get(id)!.labels.icon;
      s.center.x-=step.dx/icon.width; s.center.y+=step.dy/icon.height;
    }
    const pick=store.waitingFirst, level=pick ? previous.get(pick) : undefined, picked=pick ? entries.get(pick) : undefined;
    first(level && picked && store.workers.get(pick!)?.status==='needs_input' ? {root:picked.root,label:picked.labels[level]} : undefined,camera,W,H);
    // Needs-you remains reachable through the existing HUD/count/N; replace duplicate towering pins with our attached hand.
    for (const beacon of parts.needsYou.beacons.values()) beacon.root.visible=false;
  });
}

import * as THREE from 'three';
import { GONG } from '../../../shared/layout';
import type { FloorShape } from '../../../shared/long-table';
import { officeNav } from '../../../shared/nav';
import type { Stage, Worker } from '../../world/character';
import type { DeskView } from '../../world/types';

/** Open cells in front of the wall gong, spaced so workers don't stand on each other. */
export function partySpots(shape: FloorShape, count: number): [number, number][] {
  const nav = officeNav(shape);
  const spots: [number, number][] = [];
  for (let row = 0; row < 6 && spots.length < count; row++) {
    for (let col = 0; col < 5 && spots.length < count; col++) {
      const at: [number, number] = [GONG.x + (col - 2) * 1.1, GONG.z + 2 + row * 1.1];
      if (nav.walkable(...at)) spots.push(at);
    }
  }
  return spots;
}

/** A furniture-aware round trip, expressed in the worker's existing seat frame. */
export function partyStage(shape: FloorShape, desk: DeskView, model: Worker, at: [number, number]): Stage {
  const seat = model.root.parent!;
  seat.updateWorldMatrix(true, false);
  const inverse = seat.matrixWorld.clone().invert();
  const path = [new THREE.Vector3(), ...officeNav(shape).wayFrom(desk.def, at).map(([x, z]) => new THREE.Vector3(x, 0, z).applyMatrix4(inverse))];
  const yaw = new THREE.Vector3(GONG.x - at[0], 0, GONG.z - at[1]).transformDirection(inverse);
  return { pos: path[path.length - 1], yaw: Math.atan2(yaw.x, yaw.z), path };
}

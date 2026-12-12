import type { MapState } from '../../../shared/protocol';
import { OFFICE_MAP, planOf, type MapPlan } from '../../../shared/maps';
import { CASTLE_FLOOR, castlePlan } from '../../../shared/castle';
import type { Slice } from '../store';

declare module '../store' {
  interface Store {
    /** What the building looks like inside (see shared/maps): the same on every floor. */
    map: MapState;
    /** Down in the castle under the building (shared/castle.ts), which is a castle whatever the building's map. */
    inCastle: boolean;
    /** Where everything is on the building's map (on the castle's, down there). */
    plan(): MapPlan;
  }
  interface Topics {
    map: true;
  }
}

export const map: Slice = {
  init(s) {
    s.map = { pick: OFFICE_MAP, custom: [] };
    s.inCastle = false;
  },
  methods: {
    plan() {
      return this.inCastle ? castlePlan() : planOf(this.map.pick, this.map.custom);
    },
  },
  // The map first, so the floor's workers sit down in its seats and not the last one's.
  beforeFloor: true,
  on: {
    welcome(s, m) {
      s.map = m.map ?? { pick: OFFICE_MAP, custom: [] };
      s.inCastle = m.floor === CASTLE_FLOOR;
      return ['map'];
    },
    // Down to the castle or back up from it: onto its map, before the floor's workers sit down.
    'floor.enter'(s, m) {
      const castle = m.floor === CASTLE_FLOOR;
      if (castle === s.inCastle) return;
      s.inCastle = castle;
      return ['map'];
    },
    map(s, m) {
      // Onto another map: nobody's on a seat of the last one any more (the office forgot them too).
      const moved = m.state.pick !== s.map.pick;
      s.map = m.state;
      if (moved) for (const p of s.peers.values()) delete p.seat;
      return moved ? ['map', 'peers'] : ['map'];
    },
  },
};

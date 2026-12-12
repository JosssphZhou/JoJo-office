import type { PropModel } from './assets';
import type { ModelName } from '../models';

/** Sizes are metres; the source meshes are recentered and scaled uniformly to this height. */
export interface PropSpot {
  model: PropModel;
  x: number;
  y: number;
  z: number;
  height: number;
  yaw?: number;
  /** Floor furniture blocks walking only after its model has loaded. */
  solid?: boolean;
  /** Recolor the source's pot, wood or rug while retaining its geometry. */
  accent?: string;
  /** Items on furniture disappear with their support if that asset fails. */
  support?: ModelName;
}

export const PROP_SPOTS: readonly PropSpot[] = [
  // Side tables with a plant, books and a lamp on them. One sits just west of the desk block (which ends at x=-12.6),
  // leaving the central aisle open. The other stands along the west wall under the north window: in the lobby north of
  // the robot's desk, behind it seen from the floor, where it hides none of the machine room's racks; on the desk floors
  // just west of the lap desks of the bean bags there (which end at x=-17.2).
  // The tabletop is below the source model's highest trim.
  { model: 'prop-sideTable', x: -13.6, y: 0, z: 4, height: 0.9, solid: true },
  { model: 'prop-plantSmall2', x: -13.93, y: 0.83, z: 4, height: 0.48, accent: '#8ecae6', support: 'prop-sideTable' },
  { model: 'prop-books', x: -13.6, y: 0.83, z: 4, height: 0.17, support: 'prop-sideTable' },
  { model: 'prop-lampRoundTable', x: -13.2, y: 0.83, z: 4, height: 0.43, support: 'prop-sideTable' },
  { model: 'prop-sideTable', x: -17.55, y: 0, z: -10.2, height: 0.9, yaw: Math.PI / 2, solid: true },
  { model: 'prop-plantSmall2', x: -17.55, y: 0.83, z: -9.87, height: 0.48, yaw: Math.PI / 2, accent: '#8ecae6', support: 'prop-sideTable' },
  { model: 'prop-books', x: -17.55, y: 0.83, z: -10.2, height: 0.17, yaw: Math.PI / 2, support: 'prop-sideTable' },
  { model: 'prop-lampRoundTable', x: -17.55, y: 0.83, z: -10.6, height: 0.43, yaw: Math.PI / 2, support: 'prop-sideTable' },
  // Greenery: one at the south edge of the boards' band, between the whiteboard's stand and the next board's, and
  // one by the west windows, away from the ladder at z=0 and the desk chairs.
  { model: 'prop-pottedPlant', x: -11.5, y: 0, z: -7.9, height: 1.5, solid: true, accent: '#dfaa7b' },
  { model: 'prop-plantSmall3', x: -16.8, y: 0, z: 4.5, height: 1.15, solid: true, accent: '#8ecae6' },
  // Tea corner: the existing espresso machine remains the usable coffee source.
  { model: 'prop-toaster', x: -13.15, y: 1.03, z: 12.15, height: 0.3, yaw: Math.PI, support: 'kitchen' },
  { model: 'prop-kitchenBlender', x: -12.45, y: 1.03, z: 12.15, height: 0.48, yaw: Math.PI, support: 'kitchen' },
  { model: 'prop-plantSmall1', x: -16.65, y: 1.03, z: 12.2, height: 0.4, accent: '#f2cf91', support: 'kitchen' },
  // A low reading shelf next to Docs, not over its sign or interaction point.
  // Its boards are at source y=0.13 and 0.37, below the 0.4-high side posts.
  { model: 'prop-bookcaseOpenLow', x: -8.8, y: 0, z: 12.25, height: 1.05, yaw: Math.PI, solid: true },
  { model: 'prop-books', x: -9.05, y: 0.34125, z: 12.1, height: 0.23, yaw: Math.PI, support: 'prop-bookcaseOpenLow' },
  { model: 'prop-books', x: -8.6, y: 0.34125, z: 12.1, height: 0.25, yaw: Math.PI, support: 'prop-bookcaseOpenLow' },
  { model: 'prop-plantSmall3', x: -9, y: 0.97125, z: 12.25, height: 0.48, accent: '#8ecae6', support: 'prop-bookcaseOpenLow' },
  { model: 'prop-books', x: -8.55, y: 0.97125, z: 12.25, height: 0.2, support: 'prop-bookcaseOpenLow' },
  { model: 'prop-lampRoundFloor', x: -10.05, y: 0, z: 12.25, height: 1.85, solid: true },
  { model: 'prop-rugRound', x: -8.8, y: 0.013, z: 10.9, height: 0.021, accent: '#8ecac3' },
];

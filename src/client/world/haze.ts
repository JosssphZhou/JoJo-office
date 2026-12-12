import * as THREE from 'three';
import { FLOOR, STREET_Y, WALL_HEIGHT, WALL_T } from '../../shared/layout';
/*
 * The haze, over three.js's own fog: it thins out with height over the street (see HAZE_ABOVE), and
 * it stays outdoors. From inside the office (any floor, the loft, the garage under it, the back
 * office) its rooms are as clear as on a sunny day whatever the weather, while what's out the windows
 * fades into the fog as it does from the street. The sky (world/sky.ts) sets how far off and what
 * color the fog is, and whether you're inside.
 */

/**
 * The furthest off the haze ever is, however high up you are: past that nothing's built (the grass
 * and the road round the office end there, the city round the roof just past it), so it hides that.
 */
export const HAZE_MAX = 300;
/**
 * The haze thins out with height over the street: past HAZE_CLEAR meters up, every HAZE_ABOVE
 * meters more you see as far again as down on the street (from the roof of six floors, 3.4 times).
 */
const HAZE_CLEAR = 6;
const HAZE_ABOVE = 17.5;

/**
 * How far off something's lost in the haze (with the fog's far edge down on the street at `far`),
 * seen from or standing `above` meters over the street, whichever's higher (see HAZE).
 */
export function hazeReach(above: number, far: number): number {
  return Math.min(HAZE_MAX, far * (1 + Math.max(0, above - HAZE_CLEAR) / HAZE_ABOVE));
}

export const hazeUniforms = {
  /** Where the street is, which the haze thins out with height over. */
  skyStreet: { value: STREET_Y },
  /** How far you're inside the office, 0–1 (eased, so stepping through a door doesn't pop): its rooms aren't hazed. */
  skyHazeIn: { value: 0 },
  /** The back office (see Sky.setWing): minX, maxX, minZ, maxZ. Empty without. The sky's lights share it. */
  skyHazeWing: { value: new THREE.Vector4(1, 0, 1, 0) },
};

/** Under the floor, the garage runs out to the building's outside walls (see world/city.ts). */
const GARAGE = { minX: FLOOR.minX - WALL_T, maxX: FLOOR.maxX + WALL_T, minZ: FLOOR.minZ - WALL_T, maxZ: FLOOR.maxZ + WALL_T } as const;

/** Is `p` inside the office: within its walls on any floor, in the garage under them, or in the back office. */
export function insideOffice(p: THREE.Vector3): boolean {
  const w = hazeUniforms.skyHazeWing.value;
  const office = p.x > FLOOR.minX && p.x < FLOOR.maxX && p.z > FLOOR.minZ && p.z < FLOOR.maxZ;
  const garage = p.y < 0 && p.x > GARAGE.minX && p.x < GARAGE.maxX && p.z > GARAGE.minZ && p.z < GARAGE.maxZ;
  return office || garage || (p.x > w.x && p.x < w.y && p.z > w.z && p.z < w.w && p.y < WALL_HEIGHT);
}

const v2 = (x: number, z: number) => `vec2(${x.toFixed(3)}, ${z.toFixed(3)})`;

const PARS_VERTEX = /* glsl */ `
#ifdef USE_FOG
  varying vec3 vSkyFogAt;
#endif
`;

/** Where the vertex is in the world: the view matrix undone (its rotation's transpose), from the camera. */
const VERTEX = /* glsl */ `
#ifdef USE_FOG
  vSkyFogAt = vec3( dot( viewMatrix[ 0 ].xyz, mvPosition.xyz ), dot( viewMatrix[ 1 ].xyz, mvPosition.xyz ), dot( viewMatrix[ 2 ].xyz, mvPosition.xyz ) ) + cameraPosition;
#endif
`;

const PARS = /* glsl */ `
#ifdef USE_FOG
  varying vec3 vSkyFogAt;
  uniform float skyStreet;
  uniform float skyHazeIn;
  uniform vec4 skyHazeWing;
#endif
`;

/**
 * The haze is as thin as it is at your eye or at what you're looking at, whichever is higher. So
 * from high up you see further, the street below included, and from down on the street the top of
 * the building is as clear as the view from up there. Past HAZE_MAX there's nothing to see, whatever
 * the height.
 */
const FRAGMENT = /* glsl */ `
#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    // How many times as far off the haze is as down on the street; and past HAZE_MAX, from 45% of
    // the way there, as the haze on the roof always went.
    float skyReach = 1.0 + max( max( cameraPosition.y, vSkyFogAt.y ) - skyStreet - ${HAZE_CLEAR.toFixed(1)}, 0.0 ) / ${HAZE_ABOVE.toFixed(1)};
    float fogFactor = max( smoothstep( fogNear, fogFar, vFogDepth / skyReach ), smoothstep( ${(HAZE_MAX * 0.45).toFixed(1)}, ${HAZE_MAX.toFixed(1)}, vFogDepth ) );
  #endif
  // Seen from inside the office, its own rooms (anything within its walls, the inside of them
  // included, but not their outside, and the garage under them) aren't hazed; what's out the windows is.
  if ( skyHazeIn > 0.0 ) {
    vec2 skyOff = max( ${v2(FLOOR.minX - 0.02, FLOOR.minZ - 0.02)} - vSkyFogAt.xz, vSkyFogAt.xz - ${v2(FLOOR.maxX + 0.02, FLOOR.maxZ + 0.02)} );
    vec2 skyOffGarage = max( ${v2(GARAGE.minX - 0.02, GARAGE.minZ - 0.02)} - vSkyFogAt.xz, vSkyFogAt.xz - ${v2(GARAGE.maxX + 0.02, GARAGE.maxZ + 0.02)} );
    vec2 skyOffWing = max( skyHazeWing.xz - vSkyFogAt.xz, vSkyFogAt.xz - skyHazeWing.yw );
    bool skyIn = max( skyOff.x, skyOff.y ) < 0.0 || ( max( skyOffGarage.x, skyOffGarage.y ) < 0.0 && vSkyFogAt.y < -0.06 ) || ( max( skyOffWing.x, skyOffWing.y ) < 0.0 && vSkyFogAt.y < ${(WALL_HEIGHT + 0.005).toFixed(3)} );
    fogFactor *= 1.0 - ( skyIn ? skyHazeIn : 0.0 );
  }
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif
`;

/** Puts the haze in place of three.js's fog in `shader`, if it has fog (see the sky's onBeforeCompile). */
export function addHaze(shader: THREE.WebGLProgramParametersWithUniforms) {
  if (!shader.fragmentShader.includes('#include <fog_fragment>')) return;
  Object.assign(shader.uniforms, hazeUniforms);
  shader.vertexShader = shader.vertexShader.replace('#include <fog_pars_vertex>', `#include <fog_pars_vertex>\n${PARS_VERTEX}`).replace('#include <fog_vertex>', `#include <fog_vertex>\n${VERTEX}`);
  shader.fragmentShader = shader.fragmentShader.replace('#include <fog_pars_fragment>', `#include <fog_pars_fragment>\n${PARS}`).replace('#include <fog_fragment>', FRAGMENT);
}

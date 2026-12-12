import * as THREE from 'three';
import { isSheet, outlineNormals, versionOf } from './outline';

// The toon outline round everything in the office: after the scene, each mesh's back faces drawn
// again in the outline's color, pushed out past its edges by a fixed number of pixels, near or far.
// It's three's OutlineEffect redone: that one pushes along the normals the model is lit by, so the
// outline splits open at every hard edge, and by a share of the screen rather than pixels, so its
// width came and went. This one pushes along normals smoothed for it (core/outline.ts).

/**
 * The outline's color: the game palette's cocoa (`--game-cocoa` in styles/palette.css), every outline's
 * and the main ink's, as the page has it; its value there until the page has the palette.
 */
export function outlineColor(): string {
  const cocoa = typeof document === 'undefined' ? '' : getComputedStyle(document.documentElement).getPropertyValue('--game-cocoa').trim();
  return cocoa || '#4a3426';
}

/** How wide the outline is, in the screen's own pixels: 2 on a sharp screen (1 CSS pixel), 1.5 on a plain one. */
export const outlineWidth = (pixelRatio: number) => THREE.MathUtils.clamp(pixelRatio, 1.5, 2);

/** At most this long (ms) a frame spends working out outline normals; what's left waits for the next. */
const BUDGET_MS = 4;

const vertexShader = /* glsl */ `
#define OUTLINE_BACK 0.003
#include <common>
#include <fog_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
attribute vec3 outlineNormal;
uniform float outlineWidth;
uniform vec2 outlineResolution;
void main() {
  vec3 objectNormal = outlineNormal;
  #include <morphnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <morphtarget_vertex>
  #include <skinning_vertex>
  #include <project_vertex>
  // A hair further off than the face it's the back of (on the same line of sight), so where the main
  // pass drew back faces too (a double-sided shell's inside: hair, the crown's band) they stay on top.
  vec4 clip = projectionMatrix * vec4( mvPosition.xyz * ( 1.0 + OUTLINE_BACK ), 1.0 );
  // Which way the normal points on the screen, then that many pixels out along it.
  vec3 n = objectNormal;
  #ifdef USE_INSTANCING
    mat3 im = mat3( instanceMatrix );
    n = im * ( n / vec3( dot( im[ 0 ], im[ 0 ] ), dot( im[ 1 ], im[ 1 ] ), dot( im[ 2 ], im[ 2 ] ) ) );
  #endif
  n = normalize( normalMatrix * n );
  vec4 tip = projectionMatrix * vec4( mvPosition.xyz + n * max( - mvPosition.z, 0.01 ) * 0.01, 1.0 );
  vec2 dir = ( tip.xy / tip.w - clip.xy / clip.w ) * outlineResolution;
  float len = length( dir );
  if ( len > 1e-6 ) clip.xy += dir / len * outlineWidth * 2.0 / outlineResolution * clip.w;
  gl_Position = clip;
  #include <logdepthbuf_vertex>
  #include <clipping_planes_vertex>
  #include <fog_vertex>
}`;

const fragmentShader = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
uniform vec3 outlineColor;
uniform float outlineAlpha;
void main() {
  #include <clipping_planes_fragment>
  #include <logdepthbuf_fragment>
  gl_FragColor = vec4( outlineColor, outlineAlpha );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
  #include <premultiplied_alpha_fragment>
}`;

type Seen = { pass: number; sheet: boolean; position: THREE.BufferAttribute | THREE.InterleavedBufferAttribute; version: number };
type Swapped = { mesh: THREE.Mesh; material: THREE.Material | THREE.Material[]; onBeforeRender: THREE.Object3D['onBeforeRender'] };

/** Draws a scene with the toon outline round it (see render), or without while `enabled` is off. */
export class ToonOutline {
  enabled = true;
  /** Geometry preparation needs another draw even when the scene itself has stopped moving. */
  pending = false;
  private readonly width = { value: 2 };
  private readonly resolution = { value: new THREE.Vector2(1, 1) };
  private readonly color = { value: new THREE.Color(outlineColor()) };
  /** Each material's outline material, made the first time it's outlined. */
  private readonly outlines = new WeakMap<THREE.Material, THREE.ShaderMaterial>();
  /** In place of a mesh with no outline, so it isn't drawn in the outline pass. */
  private readonly none = new THREE.MeshBasicMaterial({ visible: false });
  private readonly viewport = new THREE.Vector4();
  /** The geometries already looked at: in which outline pass, whether it's a sheet, its positions then (see ready). */
  private readonly known = new WeakMap<THREE.BufferGeometry, Seen>();
  /** How many outline passes have been drawn. */
  private passes = 0;
  private swapped: Swapped[] = [];
  private readonly swappedIn = new Set<THREE.Object3D>();
  private spent = 0;

  constructor(private readonly renderer: THREE.WebGLRenderer) {}

  /** The scene, then its outline on top. */
  render(scene: THREE.Scene, camera: THREE.Camera) {
    const { renderer } = this;
    if (!this.enabled) {
      this.pending = false;
      renderer.render(scene, camera);
      return;
    }
    // As three's OutlineEffect drew it: the scene's background clears for it, and a scene without one
    // (your hands, see core/loop.ts) goes over what's there.
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    try {
      renderer.render(scene, camera);
    } finally {
      renderer.autoClear = autoClear;
    }
    this.renderOutline(scene, camera);
  }

  private renderOutline(scene: THREE.Scene, camera: THREE.Camera) {
    const { renderer } = this;
    renderer.getCurrentViewport(this.viewport);
    this.resolution.value.set(Math.max(1, this.viewport.z), Math.max(1, this.viewport.w));
    this.width.value = outlineWidth(renderer.getPixelRatio());
    const autoClear = renderer.autoClear;
    const autoUpdate = scene.matrixWorldAutoUpdate;
    const background = scene.background;
    const shadows = renderer.shadowMap.enabled;
    scene.matrixWorldAutoUpdate = false;
    scene.background = null;
    renderer.autoClear = false;
    renderer.shadowMap.enabled = false;
    this.spent = 0;
    this.pending = false;
    this.passes++;
    try {
      this.swapDrawn(scene);
      renderer.render(scene, camera);
    } finally {
      for (const s of this.swapped) {
        s.mesh.material = s.material;
        s.mesh.onBeforeRender = s.onBeforeRender;
      }
      this.swapped = [];
      this.swappedIn.clear();
      scene.matrixWorldAutoUpdate = autoUpdate;
      scene.background = background;
      renderer.autoClear = autoClear;
      renderer.shadowMap.enabled = shadows;
    }
  }

  /**
   * Puts outline materials on what the scene pass just drew: three's render list for `scene`, which it
   * filled as it went with what's in view and shown, this frame. The outline pass draws no more than
   * that (the same scene from the same camera), so nothing else needs one, and the list is never out of
   * date: whoever came in, went to jail or finished loading this frame is on it.
   */
  private swapDrawn(scene: THREE.Scene) {
    const list = this.renderer.renderLists.get(scene, 0);
    for (const items of [list.opaque, list.transmissive, list.transparent]) for (const item of items) this.swapIn(item.object as THREE.Mesh);
  }

  /** Puts `mesh`'s outline material on it for the outline pass, or nothing if it has none (yet). */
  private swapIn(mesh: THREE.Mesh) {
    if (!mesh.isMesh || !mesh.material || !mesh.geometry?.attributes.normal || !mesh.geometry.attributes.position) return;
    // On the list once for each of its materials' groups, swapped the first time.
    if (this.swappedIn.has(mesh)) return;
    this.swappedIn.add(mesh);
    this.swapped.push({ mesh, material: mesh.material, onBeforeRender: mesh.onBeforeRender });
    mesh.onBeforeRender = () => {};
    if (!this.ready(mesh)) {
      mesh.material = this.none;
      return;
    }
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map((m) => this.outlineOf(m)) : this.outlineOf(mesh.material);
  }

  /**
   * Whether `mesh` is outlined this frame: it gets one at all (see drawsOutline), and its geometry has
   * been looked at (whether it's a sheet, its outline normals), which a frame does only so much of.
   */
  private ready(mesh: THREE.Mesh): boolean {
    if (!mesh.visible || mesh.userData.outline === false) return false;
    const geo = mesh.geometry;
    const position = geo.attributes.position;
    let seen = this.known.get(geo);
    if (!seen) {
      if (this.spent > BUDGET_MS) { this.pending = true; return false; }
      const start = performance.now();
      seen = { pass: this.passes, sheet: isSheet(geo), position, version: versionOf(position) };
      if (!seen.sheet) outlineNormals(geo);
      this.known.set(geo, seen);
      this.spent += performance.now() - start;
    }
    // Not till the next pass, for every mesh with this geometry: three uploads a geometry's attributes
    // once a frame, and the shadows already had it this frame, so a new one would go unbound in this
    // outline pass and stay so.
    if (seen.sheet) return false;
    if (seen.pass === this.passes) { this.pending = true; return false; }
    if (seen.position !== position || seen.version !== versionOf(position)) {
      outlineNormals(geo);
      seen.position = position;
      seen.version = versionOf(position);
    }
    return true;
  }

  /** `material`'s outline material, matching it as it is now: shown or not, see-through or not, fogged or not. */
  private outlineOf(material: THREE.Material): THREE.Material {
    let outline = this.outlines.get(material);
    if (!outline) {
      outline = new THREE.ShaderMaterial({
        uniforms: {
          ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
          outlineWidth: this.width,
          outlineResolution: this.resolution,
          outlineColor: this.color,
          outlineAlpha: { value: 1 },
        },
        vertexShader,
        fragmentShader,
        side: THREE.BackSide,
      });
      this.outlines.set(material, outline);
    }
    const params = material.userData.outlineParameters as { visible?: boolean; alpha?: number } | undefined;
    const wire = (material as THREE.MeshBasicMaterial).wireframe === true;
    outline.visible = material.visible && params?.visible !== false && !wire && material.depthTest !== false;
    outline.uniforms.outlineAlpha.value = params?.alpha ?? material.opacity;
    outline.transparent = material.transparent || (params?.alpha ?? 1) < 1;
    outline.fog = (material as THREE.MeshToonMaterial).fog ?? false;
    outline.toneMapped = material.toneMapped;
    outline.premultipliedAlpha = material.premultipliedAlpha;
    if (material.clippingPlanes) {
      outline.clipping = true;
      outline.clippingPlanes = material.clippingPlanes;
      outline.clipIntersection = material.clipIntersection;
      outline.clipShadows = material.clipShadows;
    }
    return outline;
  }
}

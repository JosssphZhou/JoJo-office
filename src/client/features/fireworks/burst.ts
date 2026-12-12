// A small firework over one worker's head: a rocket climbs from above its name, bursts into a ball of sparks in
// gold, pink, sky blue and the worker's own color, and the sparks fall, shrink and flicker out. Each is a few
// dozen round dots with an ink rim, drawn by a small shader (the floor is light, so glowing add-on light would
// wash out; solid inked dots read like the rest of the office).

import * as THREE from 'three';
import { burstSparks, sparkLight, type Spark } from './logic';

const SPARKS = 64;
const CRACKLE = 18;
/** Seconds the rocket climbs before it bursts, and how high (m) it goes over where it was fired from. */
const CLIMB = 0.6;
const RISE = 2.7;
const GRAVITY = 2.4;
const DRAG = 1.5;
const BURST_SPEED = 3.3;
const HUES = ['#ffd166', '#ff5d9e', '#4cc9f0', '#ffe9a8'];

const VERTEX = `
  attribute vec4 tint;
  attribute float width;
  uniform float pxPerMeter;
  varying vec4 vTint;
  void main() {
    vTint = tint;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = width * pxPerMeter / max(0.1, -mv.z);
  }`;
const FRAGMENT = `
  varying vec4 vTint;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (d > 1.0 || vTint.a <= 0.0) discard;
    // a round dot with a dark rim
    vec3 ink = vec3(0.17, 0.18, 0.26);
    vec3 col = mix(vTint.rgb, ink, smoothstep(0.66, 0.82, d));
    gl_FragColor = vec4(col, vTint.a * (1.0 - smoothstep(0.93, 1.0, d)));
  }`;

export class Firework {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly pos: Float32Array;
  private readonly tint: Float32Array;
  private readonly width: Float32Array;
  private readonly vel: Spark[];
  private readonly hues: THREE.Color[];
  private readonly from = new THREE.Vector3();
  private age = 0;
  private burst = false;
  done = false;

  /** `from` is the point over the worker's name it is fired from; `color` the worker's own color; `scale` makes it bigger when the camera is far. */
  constructor(from: THREE.Vector3, color: string, private readonly scale: number) {
    this.from.copy(from);
    this.hues = [...HUES.map((h) => new THREE.Color(h)), new THREE.Color(color), new THREE.Color('#ffd166')];
    this.vel = [...burstSparks(SPARKS, BURST_SPEED * scale ** 0.5, this.hues.length), ...burstSparks(CRACKLE, BURST_SPEED * 0.4 * scale ** 0.5, 2).map((s) => ({ ...s, hue: 3, life: s.life + 0.5 }))];
    const n = this.vel.length + 1;
    this.pos = new Float32Array(n * 3);
    this.tint = new Float32Array(n * 4);
    this.width = new Float32Array(n);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('tint', new THREE.BufferAttribute(this.tint, 4));
    geo.setAttribute('width', new THREE.BufferAttribute(this.width, 1));
    const mat = new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { pxPerMeter: { value: 400 } }, transparent: true, depthWrite: false, depthTest: false });
    mat.userData.outlineParameters = { visible: false };
    this.points = new THREE.Points(geo, mat);
    this.points.renderOrder = 12;
    this.points.frustumCulled = false;
    this.points.userData.fixedScale = true;
    for (let i = 0; i < n; i++) this.pos.set([this.from.x, this.from.y, this.from.z], i * 3);
  }

  private set(i: number, x: number, y: number, z: number, c: THREE.Color, a: number, w: number) {
    this.pos.set([x, y, z], i * 3);
    this.tint.set([c.r, c.g, c.b, a], i * 4);
    this.width[i] = w;
  }

  /** Moves everything on by `dt` seconds. `pxPerMeter` is how many pixels a meter a meter away takes on screen; `done` is set when the last spark has gone out. */
  update(dt: number, pxPerMeter: number) {
    this.points.material.uniforms.pxPerMeter.value = pxPerMeter;
    this.age += dt;
    const n = this.vel.length;
    const dot = 0.1 * this.scale;
    if (this.age < CLIMB) {
      // The rocket: a bright point climbing, a tail of smaller, fainter ones behind it.
      const k = this.age / CLIMB;
      const rise = RISE * this.scale ** 0.7;
      const y = this.from.y + rise * (1 - (1 - k) ** 2);
      const x = this.from.x + Math.sin(k * 11) * 0.07 * this.scale;
      for (let i = 0; i < n; i++) {
        if (i < 9) this.set(i, x, y - (i + 1) * rise * 0.045, this.from.z, this.hues[0], 0.85 * (1 - i / 9), dot * (0.9 - i * 0.07));
        else this.set(i, x, y, this.from.z, this.hues[0], 0, 0);
      }
      this.set(n, x, y, this.from.z, this.hues[3], 1, dot * 1.25);
    } else {
      const t = this.age - CLIMB;
      if (!this.burst) {
        this.burst = true;
        const top = this.from.y + RISE * this.scale ** 0.7;
        for (let i = 0; i <= n; i++) this.pos.set([this.from.x, top, this.from.z], i * 3);
      }
      let alive = false;
      this.set(n, 0, 0, 0, this.hues[0], 0, 0);
      for (let i = 0; i < n; i++) {
        const s = this.vel[i];
        const light = sparkLight(t, s.life, 0.5 + 0.5 * Math.sin(t * 40 + i * 1.7));
        if (light <= 0) {
          this.tint[i * 4 + 3] = 0;
          continue;
        }
        alive = true;
        const drag = Math.exp(-DRAG * dt);
        s.vx *= drag;
        s.vz *= drag;
        s.vy = s.vy * drag - GRAVITY * dt * this.scale ** 0.5;
        const x = this.pos[i * 3] + s.vx * dt;
        const y = this.pos[i * 3 + 1] + s.vy * dt;
        const z = this.pos[i * 3 + 2] + s.vz * dt;
        // Round and full at the burst, shrinking as it burns out.
        this.set(i, x, y, z, this.hues[s.hue % this.hues.length], 1, dot * (0.45 + 0.75 * light) * (t < 0.1 ? 1.5 : 1));
      }
      if (!alive) this.done = true;
    }
    for (const name of ['position', 'tint', 'width'] as const) (this.points.geometry.attributes[name] as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose() {
    this.points.removeFromParent();
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}

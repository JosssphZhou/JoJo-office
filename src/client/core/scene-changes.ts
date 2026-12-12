import * as THREE from 'three';

type Atom = number | string | boolean | object | null | undefined;

/**
 * Reuse the canvas only when its scene inputs are unchanged. Simulation still ticks normally.
 * Compare transforms and GPU upload versions, never copy vertex buffers or serialize the scene.
 * Unknown render callbacks, skinning and videos conservatively keep drawing.
 */
export class SceneChanges {
  private previous = new WeakMap<object, Atom[]>();
  private fresh = true;

  invalidate() { this.fresh = true; }

  changed(scene: THREE.Scene, camera: THREE.Camera, extra?: unknown): boolean {
    let dirty = this.fresh;
    const seen = new WeakSet<object>();
    const remember = (key: object, values: Atom[]) => {
      const old = this.previous.get(key);
      if (!old || old.length !== values.length || values.some((v, i) => !Object.is(v, old[i]))) {
        dirty = true;
        this.previous.set(key, values);
      }
    };
    // Uniforms contain plain objects, arrays and three.js math objects. Functions and opaque
    // objects cannot be compared safely: they keep drawing instead of freezing an effect.
    const value = (v: unknown, out: Atom[], stack = new Set<object>()) => {
      if (typeof v === 'function') { out.push(v); dirty = true; return; }
      if (v === null || typeof v !== 'object') { out.push(v as Atom); return; }
      const item = v as THREE.Texture;
      if (item.isTexture) {
        out.push(item, item.version, item.source.version);
        if ((item as THREE.VideoTexture).isVideoTexture) dirty = true;
        for (const p of [item.offset, item.repeat, item.center]) out.push(p.x, p.y);
        out.push(item.rotation, item.wrapS, item.wrapT, item.minFilter, item.magFilter, item.colorSpace);
        if (!item.matrixAutoUpdate) out.push(...item.matrix.elements);
        return;
      }
      if (stack.has(v)) { dirty = true; return; }
      stack.add(v);
      if (Array.isArray(v) || ArrayBuffer.isView(v)) {
        for (const x of v as unknown as unknown[]) value(x, out, stack);
      } else {
        const record = v as Record<string, unknown>;
        if (record.elements) value(record.elements, out, stack);
        else if (Object.getPrototypeOf(v) === Object.prototype || 'isColor' in v || 'isVector2' in v || 'isVector3' in v || 'isVector4' in v || 'isPlane' in v || 'isEuler' in v || 'isQuaternion' in v) {
          for (const k of Object.keys(record)) { out.push(k); value(record[k], out, stack); }
        } else { out.push(v); dirty = true; }
      }
      stack.delete(v);
    };
    const material = (m: THREE.Material) => {
      if (dirty && !this.fresh) return;
      if (seen.has(m)) return;
      seen.add(m);
      if (m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile || m.onBeforeRender !== THREE.Material.prototype.onBeforeRender) dirty = true;
      const values: Atom[] = [];
      for (const [k, v] of Object.entries(m)) {
        // userData is application metadata. Outline parameters are its one rendering input.
        if (k === 'userData') { value(m.userData.outlineParameters, values); continue; }
        if (k === '_listeners') continue;
        values.push(k);
        if (typeof v === 'function') values.push(v);
        else value(v, values);
      }
      remember(m, values);
    };
    const visit = (o: THREE.Object3D) => {
      if (dirty && !this.fresh) return;
      const values: Atom[] = [o.visible, o.layers.mask];
      if (!o.visible) { remember(o, values); return; }
      values.push(...o.position.toArray(), ...o.quaternion.toArray(), ...o.scale.toArray(), o.renderOrder, o.castShadow, o.receiveShadow, o.frustumCulled, o.userData.outline);
      if (!o.matrixAutoUpdate) values.push(...o.matrix.elements);
      if (!o.matrixWorldAutoUpdate) values.push(...o.matrixWorld.elements);
      if ((o as THREE.Sprite).isSprite) values.push(...(o as THREE.Sprite).center.toArray());
      for (const c of o.children) values.push(c);
      if (o.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender || o.onAfterRender !== THREE.Object3D.prototype.onAfterRender) dirty = true;
      const mesh = o as THREE.Mesh;
      if (mesh.geometry) {
        const g = mesh.geometry;
        values.push(g, g.index, g.index?.version, g.drawRange.start, g.drawRange.count);
        for (const [name, a] of Object.entries(g.attributes)) {
          values.push(name, a, (a as THREE.BufferAttribute).version ?? (a as THREE.InterleavedBufferAttribute).data.version);
        }
        for (const [name, attributes] of Object.entries(g.morphAttributes)) {
          values.push(name);
          for (const a of attributes) values.push(a, (a as THREE.BufferAttribute).version ?? (a as THREE.InterleavedBufferAttribute).data.version);
        }
        for (const group of g.groups) values.push(group.start, group.count, group.materialIndex);
        if (mesh.morphTargetInfluences) values.push(...mesh.morphTargetInfluences);
        if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) dirty = true;
        const instanced = mesh as THREE.InstancedMesh;
        if (instanced.isInstancedMesh) values.push(instanced.count, instanced.instanceMatrix, instanced.instanceMatrix.version, instanced.instanceColor, instanced.instanceColor?.version);
      }
      if (mesh.material) for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) material(m);
      const light = o as THREE.Light & { groundColor?: THREE.Color; distance?: number; decay?: number; angle?: number; penumbra?: number; target?: THREE.Object3D };
      if (light.isLight) {
        values.push(light.intensity, light.distance, light.decay, light.angle, light.penumbra, o.castShadow);
        value(light.color, values); value(light.groundColor, values);
        if (light.target) values.push(...light.target.position.toArray());
      }
      remember(o, values);
      for (const child of o.children) visit(child);
    };
    camera.updateWorldMatrix(true, false);
    const view: Atom[] = [...camera.position.toArray(), ...camera.quaternion.toArray(), ...camera.projectionMatrix.elements, ...camera.matrixWorld.elements, camera.layers.mask];
    view.push(scene.backgroundBlurriness, scene.backgroundIntensity, scene.environmentIntensity, scene.overrideMaterial);
    value(scene.backgroundRotation, view); value(scene.environmentRotation, view);
    value(scene.background, view); value(scene.environment, view);
    if (scene.fog) { value(scene.fog.color, view); const fog = scene.fog as THREE.Fog & THREE.FogExp2; view.push(fog.near, fog.far, fog.density); }
    value(extra, view);
    remember(camera, view);
    if (scene.overrideMaterial) material(scene.overrideMaterial);
    visit(scene);
    this.fresh = false;
    return dirty;
  }
}

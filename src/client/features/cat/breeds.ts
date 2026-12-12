import * as THREE from 'three';
import type { CatAct } from '../../../shared/cat';
import type { ModelName } from '../../world/models';
import { toon } from '../../world/toon';

// Which model the office cat is, and how world.ts drives it: the clip each thing it does plays, how fast its
// walk carries it, which bones are its head and eyes, and how it's painted. The office's cat is CAT (its line
// is at the bottom); MAINE is the cat made in Blender before it, kept so changing that one line brings it back.

/** What it's doing, as its clips have it: one of its acts, standing about, on its way somewhere, or in the air. */
export type Look = CatAct | 'stand' | 'walk' | 'jump';

export interface CatModel {
  model: ModelName;
  /** The clip each look plays, by the last part of its name (a model's clips can be called 'Armature|walk'). */
  clips: Record<Look, string>;
  /** Metres a second its walk clip carries it at the clip's own pace: the office speeds the clip up or slows it to match. */
  stride: number;
  /** The bone that is its head: its bubbles float over it. */
  head: string;
  /** The bones that blink, if its eyes have bones. */
  eyes: string[];
  /** Puts the office's toon look on it. */
  paint(model: THREE.Object3D): void;
  /** For eyes painted on rather than boned: how open they are, 1 wide open, 0 shut. */
  lids?(open: number): void;
}

/** A clip's name without the armature's in front: 'Armature|walk' is 'walk'. */
export const clipName = (name: string) => name.slice(name.lastIndexOf('|') + 1);

// ---- 卡皮 from J-Toastie's low-poly cat (CC BY 3.0, blender/sources/cat-toastie/SOURCES.md) ------------
// blender/scripts/build_cat_toastie.py keys its clips on the source cat's own bones and paints its silver
// tabby coat into the texture it carries.

/** build_cat_toastie.py's MODEL_SCALE: it works the cat out at one size and exports it this much bigger. */
const SCALE = 1.15;
/** Its painted eyes, as build_cat_toastie.py paints them (EYE_AT, EYE_SIZE), in the model's own space at rest. */
const EYE = { x: 0.029 * SCALE, y: 0.521 * SCALE, z: 0.178 * SCALE, w: 0.0125 * SCALE, h: 0.0095 * SCALE };
const lid = { value: 1 };

/**
 * The coat's texture in toon, kept silver under the office's warm lights the way the cat before it was (MAINE): the
 * light on it keeps its brightness and toon steps but loses almost all its colour. And eyelids: the fur drawn down over
 * each eye from the top, a dark line at its edge.
 */
function coatMaterial(map: THREE.Texture | null): THREE.MeshToonMaterial {
  const coat = toon('#ffffff').clone();
  coat.map = map;
  // The fur round the eyes, and the line of a shut eye, in linear colour (the texture's are decoded to it):
  // build_cat_toastie.py's SILVER and INK.
  const fur = new THREE.Color().setRGB(0.788, 0.804, 0.824, THREE.SRGBColorSpace);
  const ink = new THREE.Color().setRGB(0.17, 0.18, 0.21, THREE.SRGBColorSpace);
  const vec = (c: THREE.Color) => `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;
  coat.onBeforeCompile = (shader, renderer) => {
    // The office's haze and lamplight (world/sky.ts) first.
    THREE.Material.prototype.onBeforeCompile.call(coat, shader, renderer);
    shader.uniforms.catOpen = lid;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCatRest;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCatRest = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCatRest;\nuniform float catOpen;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        if (catOpen < 0.98 && vCatRest.z > ${(EYE.z - 0.025).toFixed(4)}) {
          float across = (abs(vCatRest.x) - ${EYE.x.toFixed(4)}) / ${EYE.w.toFixed(4)};
          float up = (vCatRest.y - ${EYE.y.toFixed(4)} - (abs(vCatRest.x) - ${EYE.x.toFixed(4)}) * 0.25) / ${EYE.h.toFixed(4)};
          if (length(vec2(across, up)) < 1.08) {
            float edge = 2.0 * catOpen - 1.0;
            if (up > edge + 0.05) diffuseColor.rgb = ${vec(fur)};
            else if (up > edge - 0.17) diffuseColor.rgb = ${vec(ink)};
          }
        }`)
      .replace('#include <opaque_fragment>', `
        vec3 coatLight = outgoingLight / max(diffuseColor.rgb, vec3(0.001));
        float coatLuminance = dot(coatLight, vec3(0.2126, 0.7152, 0.0722));
        outgoingLight = diffuseColor.rgb * mix(coatLight, vec3(coatLuminance), 0.97) * 1.45;
        #include <opaque_fragment>`);
  };
  coat.customProgramCacheKey = () => 'cat-coat-lids-v2';
  return coat;
}

export const TOASTIE: CatModel = {
  model: 'cat-toastie',
  // Purring it sits, its eyes nearly shut (world.ts's EYES).
  clips: { stand: 'stand', walk: 'walk', sit: 'sit', sleep: 'sleep', sniff: 'sniff', groom: 'groom', stretch: 'stretch', purr: 'sit', jump: 'jump' },
  // build_cat_toastie.py's WALK_SPEED.
  stride: 0.8 * SCALE,
  head: 'Head',
  eyes: [],
  paint(model) {
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.material = coatMaterial((m.material as THREE.MeshStandardMaterial).map);
    });
  },
  lids(open) {
    lid.value = open;
  },
};

// ---- The cat made in Blender (blender/scripts/build_cat.py), the office's cat before this one ----------

/** The silver coat is painted per vertex in Blender; the office keeps that gradient. */
const MAINE_COAT: Record<string, string> = {
  Coat: '#ffffff', Pink: '#e9acaf', Nose: '#c97785', Eye: '#87b970', Ink: '#343a38', Shine: '#fffef5',
};
let maineCoat: THREE.MeshToonMaterial | null = null;
function maineCoatMaterial(): THREE.MeshToonMaterial {
  if (maineCoat) return maineCoat;
  const coat = toon('#edf4ff').clone();
  coat.vertexColors = true;
  // Preserve the office's lamplight/weather hook, then neutralise only the coat's lighting.
  // Dividing out its vertex colour keeps the silver markings and toon shadows intact.
  coat.onBeforeCompile = (shader, renderer) => {
    THREE.Material.prototype.onBeforeCompile.call(coat, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      vec3 coatLight = outgoingLight / max(diffuseColor.rgb, vec3(0.001));
      float coatLuminance = dot(coatLight, vec3(0.2126, 0.7152, 0.0722));
      outgoingLight = diffuseColor.rgb * mix(coatLight, vec3(coatLuminance), 0.92) * 1.65;
      #include <opaque_fragment>
    `);
  };
  coat.customProgramCacheKey = () => 'cat-silver-coat-v1';
  return (maineCoat = coat);
}

export const MAINE: CatModel = {
  model: 'cat-maine',
  clips: { stand: 'stand', sleep: 'sleep', sit: 'sit', groom: 'groom', stretch: 'stretch', purr: 'purr', sniff: 'sniff', walk: 'walk', jump: 'jump' },
  // build_cat.py's WALK_SPEED, from build_dog.py.
  stride: 0.8,
  head: 'head',
  eyes: ['eye_L', 'eye_R'],
  paint(model) {
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const name = (m.material as THREE.Material).name;
      m.material = name === 'Coat' ? maineCoatMaterial() : toon(MAINE_COAT[name] ?? '#ffffff');
    });
  },
};

/** The office's cat. The page's address can ask for the one before it, to compare them: `?cat=maine`. */
export const CAT: CatModel = typeof location !== 'undefined' && new URLSearchParams(location.search).get('cat') === 'maine' ? MAINE : TOASTIE;

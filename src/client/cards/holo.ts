// What the card is made of: the painted face and back (face.ts, back.ts), lit by one light that stays put in
// the room, so a glare slides across the card as it turns. Over the face lies a laser film: fine lines that split
// the light into a rainbow, which shifts with the angle and runs and flows the way the card is moving (drift.ts),
// brightest on the silver frame; where the face's map says glitter, tiny facets each catch the light at their own
// angle and wink. The letters are cut into the face (pixel-type.ts): their pits' sides light and darken as the
// card turns, catch the light like metal, and in the top tier's a rainbow of their own runs in the cuts. Written
// for these cards; no code from elsewhere.
import * as THREE from 'three';
import { HEIGHT, WIDTH } from './body';
import { FLOW_PERIOD } from './drift';
import type { Carving } from './pixel-type';

/** The laser: how many rainbows fit across a card width the way it runs, how far its colors move for a turn of the
 * card (per unit of the light and your eye's slant along it), and its fine lines, how many to a card width and
 * which way across they lie (the way they are spaced, x right, y up). */
const BANDS = 1 / FLOW_PERIOD;
const ANGLE = 0.8;
const LINES = 110;
const LINE_ACROSS = new THREE.Vector2(1, -0.55).normalize();
/** The rainbow in the cut letters: finer than the film's, lying still across the card (the way its colors change,
 * mostly up the card), and swinging further for the same turn, so it is never in step with the film. */
const CUT_BANDS = 2.5 * BANDS;
const CUT_ANGLE = 2.2;
const CUT_ACROSS = new THREE.Vector2(0.3, 1).normalize();
/** A number written into the shader. */
const num = (x: number) => x.toFixed(4);

const vertexShader = /* glsl */ `
  attribute float aPart;
  varying vec2 vUv;
  varying float vPart;
  varying vec3 vNormalW;
  varying vec3 vPosW;
  varying vec3 vAcrossW;
  varying vec3 vUpW;
  void main() {
    vUv = uv;
    vPart = aPart;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vPosW = world.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vAcrossW = normalize(mat3(modelMatrix) * vec3(1.0, 0.0, 0.0));
    vUpW = normalize(mat3(modelMatrix) * vec3(0.0, 1.0, 0.0));
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragmentShader = /* glsl */ `
  uniform sampler2D uFace;
  uniform sampler2D uBack;
  uniform sampler2D uMap;
  uniform vec3 uLight;
  uniform float uFoil;
  // What is inside the card behind a see-through window (interior.ts), drawn from this camera at this size.
  uniform sampler2D uInner;
  uniform vec4 uInnerAt;
  uniform float uWindow;
  // The laser (drift.ts): the way its rainbow runs (x right, y up), how far it has flowed that way in card widths,
  // and how hard the card is moving, 0 still to 1.
  uniform vec2 uGrain;
  uniform float uFlow;
  uniform float uRush;
  // The relief of the cut letters (face.ts), and how they are cut: how deep, how much metal, how much laser.
  uniform sampler2D uRelief;
  uniform vec3 uCarve;
  varying vec2 vUv;
  varying float vPart;
  varying vec3 vNormalW;
  varying vec3 vPosW;
  varying vec3 vAcrossW;
  varying vec3 vUpW;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  vec3 spectrum(float t) { return 0.5 + 0.5 * cos(6.28318 * (t + vec3(0.0, 0.33, 0.67))); }

  void main() {
    vec3 n = normalize(vNormalW);
    vec3 toEye = normalize(cameraPosition - vPosW);
    vec3 toLight = normalize(uLight - vPosW);
    vec3 half_ = normalize(toEye + toLight);
    bool back = vPart > 0.75;
    // A little sharper than the mipmaps would pick, so the pixel letters keep their edges as the card tilts.
    vec4 face = texture2D(uFace, vUv, -0.6);
    vec3 paint = back ? texture2D(uBack, vUv, -0.6).rgb : face.rgb;
    // Through the window (the face premultiplied, see-through there): the inside, lit already in its own right.
    vec3 inner = vec3(0.0);
    if (!back && uWindow > 0.5) inner = texture2D(uInner, (gl_FragCoord.xy - uInnerAt.xy) / uInnerAt.zw).rgb * (1.0 - face.a);
    vec3 map = texture2D(uMap, back ? vec2(1.0 - vUv.x, vUv.y) : vUv).rgb;
    float foil = map.r * uFoil;
    // The back is the face's map turned over: only its frame, the same both sides, glitters.
    float glitter = back ? map.g * map.r : map.g;
    float shine = map.b;

    // Lit by the light: as painted when the card lies still, darker turned away from it, brighter turned to it.
    float lit = clamp(dot(n, toLight), 0.0, 1.0);
    vec3 color = paint * (0.62 + 0.63 * lit) + inner * (0.86 + 0.2 * lit);

    // The laser film. Which color a point shows depends on where it is along the way the rainbow runs and on the
    // slant of the light and your eye along it, so the colors shift as the card turns, and the rainbow runs the way
    // the card is moving and flows along it. Its fine lines are cut into the film and stay put. It is faint while
    // the card lies still, comes on as the card turns, and comes on further the harder the card is moved.
    vec3 seen = normalize((viewMatrix * vec4(n, 0.0)).xyz);
    float turned = smoothstep(0.03, 0.5, length(seen.xy));
    vec2 at = vec2(vUv.x - 0.5, (vUv.y - 0.5) * ${num(HEIGHT / WIDTH)});
    vec3 grain = vAcrossW * uGrain.x + vUpW * uGrain.y;
    float hue = (dot(at, uGrain) - uFlow) * ${num(BANDS)} + dot(toLight + toEye, grain) * ${num(ANGLE)};
    // Each rainbow runs from red round through violet, blue and cyan to green (the colors that sit well on these
    // purple cards), with a dark gap before the next, as a grating's orders come.
    float order = fract(hue);
    vec3 rainbow = spectrum(order * 0.78);
    float bright = smoothstep(0.0, 0.12, order) * (1.0 - smoothstep(0.72, 0.96, order));
    float lines = dot(at, vec2(${num(LINE_ACROSS.x)}, ${num(LINE_ACROSS.y)})) * ${num(LINES)};
    // Each line drawn with its edges smoothed over a pixel; lines too fine to draw become their average.
    float pixel = fwidth(lines);
    float line = clamp((0.25 - abs(fract(lines) - 0.5)) / max(pixel, 1e-4) + 0.5, 0.0, 1.0);
    line = mix(line, 0.5, smoothstep(0.3, 0.6, pixel));
    vec3 film = rainbow * mix(0.25, 1.0, line) * mix(0.2, 1.0, bright);
    // Where: all over the frame and the panel, strongest on the card with the silver frame; less over the words;
    // never over the window, so what is inside keeps its own colors.
    float frame = max(map.r, smoothstep(0.7, 0.78, map.b));
    float window_ = back ? 0.0 : smoothstep(0.3, 0.7, map.g) * (1.0 - map.r);
    float ink = smoothstep(0.12, 0.45, dot(paint, vec3(0.2126, 0.7152, 0.0722)));
    float panel = (1.0 - frame) * (1.0 - window_) * (1.0 - 0.85 * ink);
    float laser = (frame * mix(0.55, 1.0, uFoil) + panel * mix(0.26, 0.4, uFoil)) * mix(0.25, 1.0, max(turned, uRush)) * (1.0 + 0.6 * uRush);
    // On the silver, with bands of light along it as polished metal has, the rainbow colors the metal itself;
    // elsewhere the film lays its light over what is painted.
    float bands = 0.9 + 0.12 * sin(6.28318 * hue);
    color = mix(color, color * bands * (0.3 + 1.5 * film), min(1.0, laser) * foil);
    color += film * laser * (1.0 - foil) * 0.18;

    // The cut letters. The relief says where the cuts are (blue) and which way each pit's sides face (red, green).
    vec3 relief = back ? vec3(0.5, 0.5, 0.0) : texture2D(uRelief, vUv, -0.6).rgb;
    if (relief.b > 0.004) {
      vec2 side = (relief.rg - 0.5) * 2.0;
      // The sides are painted lit and shaded as the light falls on the card lying still; as it turns, a side turned
      // further toward the light brightens and one turned away darkens.
      vec2 still = normalize(uLight - vec3(at, 0.0)).xy;
      vec2 now = vec2(dot(toLight, vAcrossW), dot(toLight, vUpW));
      color *= max(0.0, 1.0 + 2.2 * dot(side, now - still) * uCarve.x);
      // Metal along the cuts: a side tipped to mirror the light flashes.
      vec3 tipped = normalize(n + (vAcrossW * side.x + vUpW * side.y) * 1.2);
      color += pow(max(dot(tipped, half_), 0.0), 90.0) * length(side) * uCarve.y * 1.4;
      // The laser in the cuts: its own rainbow, which shifts again on each pit's sides; on the letters' ink, so they
      // stay as bright as they were painted, and stronger as the card turns.
      vec2 across = vec2(${num(CUT_ACROSS.x)}, ${num(CUT_ACROSS.y)});
      vec3 acrossW = vAcrossW * across.x + vUpW * across.y;
      vec3 alongW = vAcrossW * across.y - vUpW * across.x;
      float cutHue = dot(at, across) * ${num(CUT_BANDS)} + dot(toLight + toEye, acrossW) * ${num(CUT_ANGLE)} + dot(toLight + toEye, alongW) * ${num(CUT_ANGLE / 2)} + dot(side, vec2(0.35, 0.25));
      vec3 bow = spectrum(cutHue);
      float lum = dot(color, vec3(0.2126, 0.7152, 0.0722));
      color = mix(color, bow * (0.08 + 1.3 * lum), relief.b * uCarve.z * mix(0.5, 0.85, max(turned, uRush)));
      // And a band of light along the metal of the cuts, one to each rainbow, that sweeps across the letters as
      // the card turns, as it does across polished metal.
      float band = pow(0.5 + 0.5 * cos(6.28318 * (cutHue * 0.5 + 0.25)), 8.0);
      color += band * relief.b * uCarve.y * (0.12 + 0.6 * lum) * mix(0.35, 1.0, max(turned, uRush));
    }

    // The glare: the light mirrored in the card, a small bright spot in a faint wider one. A sheen round it
    // brightens what is painted and leaves the dark ground dark; the spot washes over everything, as glare does.
    float nh = max(dot(n, half_), 0.0);
    float spot = pow(nh, 2000.0) * 0.9 + pow(nh, 240.0) * 0.025;
    float sheen = pow(nh, 28.0);
    vec3 tint = mix(vec3(1.0), rainbow, foil * 0.7);
    color *= 1.0 + sheen * 0.45 * shine;
    color += tint * spot * shine;

    // Glitter: facets a few pixels across, each tipped its own way, winking when one mirrors the light. They are
    // tipped too little to catch it while the card lies still; turn it toward the light and they come on.
    vec2 cells = vUv * vec2(120.0, 168.0);
    vec2 cell = floor(cells);
    vec2 within = fract(cells) - 0.5;
    vec3 facet = normalize(n + (vAcrossW * (hash(cell + 3.1) - 0.5) + vUpW * (hash(cell + 7.7) - 0.5)) * 0.6);
    float wink = pow(max(dot(facet, half_), 0.0), 300.0);
    wink *= step(0.7, hash(cell)) * smoothstep(0.5, 0.1, length(within));
    // Each facet tinted by where it is and the angle it is seen at, apart from the film.
    float slant = dot(half_, vAcrossW) * 2.6 - dot(half_, vUpW) * 2.0;
    vec3 sparkle = spectrum((vUv.x * 0.9 + vUv.y * 1.35) * 1.7 + slant);
    color += mix(vec3(1.0), sparkle, 0.35) * wink * glitter * 1.6;

    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }
`;

/** A canvas as a texture: sharp at an angle, read as sRGB. */
export function canvasTexture(canvas: HTMLCanvasElement, anisotropy: number): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  return t;
}

/** Where the light hangs, in card widths from a card's middle: up to the left, in front of it. A card lying still
 * mirrors it just off its top left corner, so the glare comes on as the card turns toward the light. */
export const LIGHT = new THREE.Vector3(-2.6, 3, 3);

/** A relief with no cuts, for a face whose letters are only painted. */
let uncut: THREE.DataTexture | null = null;
function noRelief(): THREE.DataTexture {
  if (!uncut) {
    uncut = new THREE.DataTexture(new Uint8Array([128, 128, 0, 255]), 1, 1);
    uncut.needsUpdate = true;
  }
  return uncut;
}

/** A canvas of plain numbers as a texture, such as a map or a relief: no color conversion. */
export function dataTexture(canvas: HTMLCanvasElement, anisotropy: number): THREE.CanvasTexture {
  const t = canvasTexture(canvas, anisotropy);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

/** The card's material; with `window`, the face is see-through in the avatar's window (premultiplied), and
 * uInner is to hold what is behind it: the part of the canvas round the window that uInnerAt gives, from its
 * bottom left corner and in its pixels (stage.ts). With `carved`, the face's letters are cut into it: the relief
 * paintCarvedFace drew (face.ts) as a texture (dataTexture), and how the card's tier cuts them (looks.ts). */
export function holoMaterial(face: THREE.Texture, back: THREE.Texture, map: THREE.Texture, foil: boolean, window = false, carved?: { relief: THREE.Texture; cut: Carving }): THREE.ShaderMaterial {
  const cut = carved?.cut;
  return new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uFace: { value: face },
      uBack: { value: back },
      uMap: { value: map },
      uLight: { value: LIGHT },
      uFoil: { value: foil ? 1 : 0 },
      uInner: { value: null },
      uInnerAt: { value: new THREE.Vector4(0, 0, 1, 1) },
      uWindow: { value: window ? 1 : 0 },
      uGrain: { value: new THREE.Vector2(Math.SQRT1_2, Math.SQRT1_2) },
      uFlow: { value: 0 },
      uRush: { value: 0 },
      uRelief: { value: carved?.relief ?? noRelief() },
      uCarve: { value: new THREE.Vector3(cut?.depth ?? 0, cut?.metal ?? 0, cut?.laser ?? 0) },
    },
  });
}

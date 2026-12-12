import { KING_LEGS, type LegStyle } from './king-legs';

// How the king's robes look (see person-king.ts), and the same robes in the wardrobe's other colours and
// cut down into other suits: every colour and size is here, so a look can be changed without the code.

/** How the robes look. */
export interface KingStyle {
  crown: 'points' | 'imperial' | 'fleur';
  /** The crown's band: how wide round, how tall, and how far up the head it sits (head-local). */
  crownR: number;
  bandH: number;
  crownY: number;
  /** How many points round it, how tall, and how far it tips back. */
  points: number;
  pointH: number;
  tilt: number;
  gold: string;
  goldDark: string;
  /** A velvet cap filling the crown (the imperial crown always has one). */
  cap: boolean;
  /** The crown's velvet cap, and the gems round its band (the first one at the front). */
  velvet: string;
  gems: string[];
  /** The cape: length down from the shoulders, round at the top and the hem, how far it wraps at each, its folds. */
  capeLen: number;
  capeTop: number;
  capeHem: number;
  wrapTop: number;
  wrapHem: number;
  pleats: number;
  /** How much of the cape's swing bends the cloth (the rest tips it whole from the shoulders), 0 to 1. */
  bend: number;
  /** How much narrower the cape goes behind them sitting, 0 to 1, so it stays behind a chair's back. */
  sitTuck: number;
  capeColor: string;
  capeLining: string;
  /** Ermine round the neck (a collar, or a short capelet over the shoulders), and along the cape's hem. */
  ermine: 'collar' | 'capelet';
  hemFur: boolean;
  fur: string;
  spots: string;
  /** How big the ermine's black tails are, and how far the capelet reaches out (1 is over the shoulders). */
  spotSize: number;
  capelet: number;
  /** A tunic over the shirt (null keeps their own shirt), its gold belt, and a chain with a medallion. */
  tunic: string | null;
  belt: boolean;
  chain: boolean;
  /** A long velvet robe from the waist down to the shins, edged with ermine (null: none). */
  robe: string | null;
  /** How high off the floor the robe's hem is (body-local; the feet are at 0.05). */
  robeHem: number;
  /** A scepter in the right hand while it has nothing else to hold. */
  scepter: boolean;
  /** The crown, the cape and the king's own modelled face. Without them it's only the robes, over their own head. */
  regalia: boolean;
  /** Dressed in the modelled robes (king-regalia.glb, see person-king-model.ts) once they load, else only in the ones made here. */
  model: boolean;
  /** The modelled robes' colours by material (Velvet, Robe, Gold, GoldShadow, Fur, FurDetail, Lining, Ink, Ruby…); left out, as modelled. */
  paint?: Partial<Record<string, string>>;
  /** The modelled gold drawn shiny, as metal; off, it's as matt as the cloth (a bathrobe's piping). */
  shiny: boolean;
  /** What's on the legs under the robe (see king-legs.ts). */
  legs: LegStyle;
}

export const KING: KingStyle = {
  crown: 'points',
  crownR: 0.32,
  bandH: 0.13,
  crownY: 0.2,
  points: 5,
  pointH: 0.17,
  tilt: -0.12,
  gold: '#ffcf3f',
  goldDark: '#c98a12',
  cap: true,
  velvet: '#8f1028',
  gems: ['#e63946', '#3a86ff', '#2a9d8f'],
  capeLen: 0.92,
  capeTop: 0.27,
  capeHem: 0.5,
  wrapTop: 1.1,
  wrapHem: 1.35,
  pleats: 4,
  bend: 0.8,
  sitTuck: 1,
  capeColor: '#a3122a',
  capeLining: '#ffd166',
  ermine: 'capelet',
  hemFur: true,
  fur: '#fffaf3',
  spots: '#1d1d1d',
  spotSize: 1.5,
  capelet: 1,
  tunic: null,
  belt: true,
  chain: false,
  robe: '#8f1028',
  robeHem: 0.2,
  scepter: true,
  regalia: true,
  model: true,
  shiny: true,
  legs: KING_LEGS,
};

/**
 * The king's robes in another colour: `velvet` for the cape, the crown's cap and the sleeves, `robe` for
 * the doublet, the skirt and the breeches under it, `metal` (and its `shade`) for the crown, the trim and
 * the scepter, `lining` inside the cape.
 */
function recolour(velvet: string, robe: string, metal: string, shade: string, lining: string, fur = KING.fur): KingStyle {
  return {
    ...KING,
    gold: metal,
    goldDark: shade,
    velvet,
    capeColor: velvet,
    capeLining: lining,
    robe,
    fur,
    legs: { ...KING_LEGS, breeches: robe },
    paint: { Velvet: velvet, Robe: robe, Gold: metal, GoldShadow: shade, Lining: lining, Fur: fur, FurDetail: fur },
  };
}

/** The wardrobe's robe colours, by suit: only ever on the one person the office crowns (see crownIfKing). */
export const ROBE_COLORS: Readonly<Record<string, KingStyle>> = {
  'robe-black-gold': recolour('#2b2733', '#18161e', '#edb83f', '#a66a24', '#edb83f'),
  'robe-blue-silver': recolour('#2449a8', '#192f6d', '#dfe4ec', '#8b95a5', '#cfd8e6', '#f6f8fc'),
  'robe-white-gold': recolour('#f4efe4', '#e6decd', '#edb83f', '#a66a24', '#edb83f'),
  'robe-emerald': recolour('#177a5b', '#0f533d', '#edb83f', '#a66a24', '#edb83f'),
};

const GOWN = '#1f1d26';
const HOOD = '#7a1e2c';
const PIPING = '#d9a93f';

/** A doctor's black gown, its facings and hood crimson velvet and its trim gold: the robes without the crown, the cape or the scepter. */
export const DOCTOR: KingStyle = {
  ...KING,
  regalia: false,
  scepter: false,
  tunic: GOWN,
  robe: GOWN,
  velvet: GOWN,
  capeColor: GOWN,
  gold: PIPING,
  goldDark: '#8f6420',
  fur: HOOD,
  spots: HOOD,
  legs: { breeches: GOWN, stocking: '#2b2932', leather: '#151418', sole: '#0c0b0e', trim: null },
  paint: { Velvet: GOWN, Robe: GOWN, Gold: PIPING, GoldShadow: '#8f6420', Fur: HOOD, FurDetail: HOOD, Ink: HOOD, Ruby: PIPING },
};

const TOWEL = '#f6f3ec';
const TRIM = '#9fd0e3';

/** A white towelling bathrobe with pale blue piping and sash, over bare legs in slippers. */
export const BATHROBE: KingStyle = {
  ...KING,
  regalia: false,
  scepter: false,
  shiny: false,
  tunic: TOWEL,
  robe: TOWEL,
  velvet: TOWEL,
  capeColor: TOWEL,
  gold: TRIM,
  goldDark: '#6aa6bf',
  fur: '#ffffff',
  spots: '#ffffff',
  legs: { breeches: TOWEL, stocking: TOWEL, leather: '#fbfaf6', sole: TRIM, trim: null, bare: true, slippers: true },
  paint: { Velvet: TOWEL, Robe: TOWEL, Gold: TRIM, GoldShadow: '#6aa6bf', Fur: '#ffffff', FurDetail: '#ffffff', Ink: '#ffffff', Ruby: TRIM },
};

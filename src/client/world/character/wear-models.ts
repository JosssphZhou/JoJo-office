// The wardrobe's model files (see wear-catalog.ts), each loaded the first time someone has it on:
// world/models.ts takes them in with preload off, as it does the dogs. Each file has a SOURCES.md
// beside it, as in models/kenney-furniture/, and a name starting wear- (wear-knight-helmet.glb): the
// LAN visitor door hands out model files by name, and wear-* is on its list (server/lan-visitor/http.ts).
//
// Each is made in the frame of the slot it goes in (see person-wear.ts), round the king, so it needs no
// fit. blender/scripts/build_wear.py writes them all: pieces of KayKit's Adventurers, the LowPoly Glasses
// Pack and Quaternius's models, recoloured, or a few shapes of its own (the folders' SOURCES.md say which).
import knightHelmet from '../../models/wear-kaykit/wear-knight-helmet.glb?url';
import bearHat from '../../models/wear-kaykit/wear-bear-hat.glb?url';
import partyHat from '../../models/wear-primitives/wear-party-hat.glb?url';
import topHat from '../../models/wear-primitives/wear-top-hat.glb?url';
import beret from '../../models/wear-primitives/wear-beret.glb?url';
import chefHat from '../../models/wear-primitives/wear-chef-hat.glb?url';
import goggles from '../../models/wear-glasses/wear-goggles.glb?url';
import roundGlasses from '../../models/wear-glasses/wear-round-glasses.glb?url';
import squareGlasses from '../../models/wear-glasses/wear-square-glasses.glb?url';
import aviators from '../../models/wear-glasses/wear-aviators.glb?url';
import heartGlasses from '../../models/wear-primitives/wear-heart-glasses.glb?url';
import monocle from '../../models/wear-primitives/wear-monocle.glb?url';
import backpack from '../../models/wear-quaternius/wear-backpack.glb?url';
import sword from '../../models/wear-kaykit/wear-sword.glb?url';
import shield from '../../models/wear-kaykit/wear-shield.glb?url';
import staff from '../../models/wear-kaykit/wear-staff.glb?url';
import wand from '../../models/wear-kaykit/wear-wand.glb?url';
import bow from '../../models/wear-kaykit/wear-bow.glb?url';
import beerMug from '../../models/wear-kaykit/wear-beer-mug.glb?url';
import book from '../../models/wear-kaykit/wear-book.glb?url';
import potion from '../../models/wear-quaternius/wear-potion.glb?url';

export const WEAR_MODELS = {
  'wear-knight-helmet': { url: knightHelmet, preload: false },
  'wear-bear-hat': { url: bearHat, preload: false },
  'wear-party-hat': { url: partyHat, preload: false },
  'wear-top-hat': { url: topHat, preload: false },
  'wear-beret': { url: beret, preload: false },
  'wear-chef-hat': { url: chefHat, preload: false },
  'wear-goggles': { url: goggles, preload: false },
  'wear-round-glasses': { url: roundGlasses, preload: false },
  'wear-square-glasses': { url: squareGlasses, preload: false },
  'wear-aviators': { url: aviators, preload: false },
  'wear-heart-glasses': { url: heartGlasses, preload: false },
  'wear-monocle': { url: monocle, preload: false },
  'wear-backpack': { url: backpack, preload: false },
  'wear-sword': { url: sword, preload: false },
  'wear-shield': { url: shield, preload: false },
  'wear-staff': { url: staff, preload: false },
  'wear-wand': { url: wand, preload: false },
  'wear-bow': { url: bow, preload: false },
  'wear-beer-mug': { url: beerMug, preload: false },
  'wear-book': { url: book, preload: false },
  'wear-potion': { url: potion, preload: false },
} as const satisfies Record<string, { url: string; preload: false }>;

export type WearModel = keyof typeof WEAR_MODELS;

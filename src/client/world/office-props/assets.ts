import chairDeskUrl from '../../models/kenney-furniture/chairDesk.glb?url';
import computerScreenUrl from '../../models/kenney-furniture/computerScreen.glb?url';
import computerKeyboardUrl from '../../models/kenney-furniture/computerKeyboard.glb?url';
// Kenney Furniture Kit, CC0. See models/kenney-furniture/SOURCES.md.
import pottedPlantUrl from '../../models/kenney-furniture/pottedPlant.glb?url';
import plantSmall1Url from '../../models/kenney-furniture/plantSmall1.glb?url';
import plantSmall2Url from '../../models/kenney-furniture/plantSmall2.glb?url';
import plantSmall3Url from '../../models/kenney-furniture/plantSmall3.glb?url';
import booksUrl from '../../models/kenney-furniture/books.glb?url';
import bookcaseOpenLowUrl from '../../models/kenney-furniture/bookcaseOpenLow.glb?url';
import sideTableUrl from '../../models/kenney-furniture/sideTable.glb?url';
import lampRoundFloorUrl from '../../models/kenney-furniture/lampRoundFloor.glb?url';
import lampRoundTableUrl from '../../models/kenney-furniture/lampRoundTable.glb?url';
import rugRoundUrl from '../../models/kenney-furniture/rugRound.glb?url';
import kitchenBlenderUrl from '../../models/kenney-furniture/kitchenBlender.glb?url';
import toasterUrl from '../../models/kenney-furniture/toaster.glb?url';
import bookcaseClosedDoorsUrl from '../../models/kenney-furniture/bookcaseClosedDoors.glb?url';
import coatRackStandingUrl from '../../models/kenney-furniture/coatRackStanding.glb?url';

export const OFFICE_PROP_MODELS = {
  'prop-chairDesk': { url: chairDeskUrl, preload: true },
  'prop-computerScreen': { url: computerScreenUrl, preload: true },
  'prop-computerKeyboard': { url: computerKeyboardUrl, preload: true },
  'prop-pottedPlant': { url: pottedPlantUrl, preload: true },
  'prop-plantSmall1': { url: plantSmall1Url, preload: true },
  'prop-plantSmall2': { url: plantSmall2Url, preload: true },
  'prop-plantSmall3': { url: plantSmall3Url, preload: true },
  'prop-books': { url: booksUrl, preload: true },
  'prop-bookcaseOpenLow': { url: bookcaseOpenLowUrl, preload: true },
  'prop-sideTable': { url: sideTableUrl, preload: true },
  'prop-lampRoundFloor': { url: lampRoundFloorUrl, preload: true },
  'prop-lampRoundTable': { url: lampRoundTableUrl, preload: true },
  'prop-rugRound': { url: rugRoundUrl, preload: true },
  'prop-kitchenBlender': { url: kitchenBlenderUrl, preload: true },
  'prop-toaster': { url: toasterUrl, preload: true },
  // The lobby's dressing room (features/wardrobe): its wardrobes and its coat rack.
  'prop-bookcaseClosedDoors': { url: bookcaseClosedDoorsUrl, preload: true },
  'prop-coatRackStanding': { url: coatRackStandingUrl, preload: true },
} as const;

export type PropModel = keyof typeof OFFICE_PROP_MODELS;

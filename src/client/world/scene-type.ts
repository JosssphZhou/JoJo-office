// The type of text drawn into the 3D scene: name tags, door and desk signs, task cards, the pets' tags and the
// boards. Its interface twin is ui/kit/type.css; docs/界面设计.md (「场景文字」) has both.
//
// The font itself is SCENE_FONT in scene-text.ts, the same stack as `--ui-font`: the system font for Latin and
// digits, PingFang SC (then the Windows and Linux faces) for Chinese. PingFang stops at Semibold, so weights over
// 600 only thicken the Latin; titles keep 700 for a little presence across the room, everything else is 600 or less.

export { SCENE_FONT, sceneFont } from './scene-text';
export const SCENE_MONO = "'SF Mono', ui-monospace, Menlo, Consolas, 'PingFang SC', monospace";

export const SCENE_WEIGHT = { title: 700, strong: 600, body: 500 } as const;

/**
 * Canvas pixels drawn per pixel of `size`. A label's size in the world doesn't change with it, only how
 * sharp it is: three times over keeps Chinese strokes apart up close on a 2x screen, where a card can come out
 * bigger than it was drawn.
 */
export const TEXT_RES = 3;

/** A pill label's height over its text size (textSprite and textPlane draw the text in the middle of it). */
export const PILL_HEIGHT = 1.6;

/**
 * How tall the text on a worker's name tag comes out on the screen, in CSS pixels, whatever the distance: a
 * name is read at a glance, so its glyphs (about 0.94 of the size) stay at 18px or more, and never over 24px
 * (a banner over the next desk). See docs/界面设计.md, 「可读性」.
 */
export const NAME_TAG_PX = { min: 20, most: 24 } as const;

/**
 * How tall a task card's text comes out on the screen (CSS px), whatever the distance: its smallest text (the
 * status chip, the body) never under 15px, which keeps its title at 20px or more, and the title never over 28px.
 * features/label-layout sizes the card to it.
 */
export const TASK_CARD_PX = { min: 15, most: 28 } as const;

/** The text size (canvas pixels before TEXT_RES) a name tag is drawn at: worker and pet tags alike. */
export const NAME_TAG_SIZE = 36;

/**
 * The task card over a worker's head (world/scene-label.ts draws it), in canvas pixels before its own
 * resolution: the status chip, a bold title of up to 2 lines, and a body of up to 3. Its look (outline,
 * corners, tail, shadow) is scene-label.ts's; these are only its type. A card shows within 4 to 5 m (label-layout's CARD); at
 * 5 m on a 900px-high window this comes to about 15px for the title, 12.5px for the body and 12px for the
 * chip before label-layout grows the card to keep them at 13px or more, and at 2 m about two and a half times that.
 */
export const TASK_CARD = {
  chip: 16,
  chipHeight: 26,
  title: 22,
  /** The smallest a one-line title shrinks to before it is cut. */
  titleMin: 18,
  titleLine: 29,
  body: 17,
  bodyLine: 23,
  /** Widest a line may get, in the same pixels; a card whose title stays on one line may take `oneLineWidth`. */
  maxWidth: 340,
  oneLineWidth: 320,
  pad: 14,
} as const;

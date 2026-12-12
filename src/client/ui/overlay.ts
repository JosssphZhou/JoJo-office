// The text that sits over the 3D office (the floor's name, the hint bar, the upgrade banner) is written by
// many features, some of it from dictionary entries that still open with an emoji. Here the pieces get the
// kit's icons in place of those emoji whatever writes to them (see kit/emoji.ts), so the HUD shows no emoji.
import { $ } from './dom';
import { watchEmoji } from './kit/emoji';

/** Watches the HUD's text for emoji, once. */
export function watchHudEmoji() {
  watchEmoji($('hint'), 14);
  watchEmoji($('project-name'), 16);
  watchEmoji($('project-meta'), 12);
  watchEmoji($('upgrade-banner'), 14);
  watchEmoji($('waiting'), 14);
}

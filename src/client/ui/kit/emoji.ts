// Emoji on screen become the kit's icons. A string that reaches the screen with an emoji in it (a dictionary
// entry like "🛗 Elevator", a toast from anywhere in the office) is drawn as an icon followed by its words, so a
// window needs no per-string change, and once the words lose their emoji nothing here fires. The table is the one
// in docs/界面设计.md. An emoji it has no icon for is dropped, because the page shows no emoji. The 3D scene's own
// text (name tags, bubbles over heads) doesn't pass through here.
import { icon, type IconName } from './icons';

/** What each emoji turns into. */
export const EMOJI_ICON: Readonly<Record<string, IconName>> = {
  '✕': 'close', '✅': 'circle-check', '✓': 'check', '✔': 'check', '→': 'arrow-right', '⚙': 'settings', '🔀': 'git-pull-request',
  '🌿': 'branch', '⎇': 'branch', '🛗': 'arrow-up-down', '🙋': 'hand', '🤖': 'bot', '💬': 'message-square', '🤝': 'handshake',
  '☰': 'menu', '📋': 'clipboard-list', '📌': 'pin', '⚠': 'triangle-alert', '↗': 'external-link', '✨': 'sparkles', '⏳': 'hourglass',
  '🍸': 'martini', '📝': 'square-pen', '🚫': 'ban', '🏎': 'car', '🎤': 'mic', '🖼': 'image', '💤': 'moon', '🏢': 'building',
  '👥': 'users', '🎯': 'target', '💸': 'coins', '🖥': 'monitor', '✏': 'pencil', '✋': 'hand', '⛔': 'octagon-x', '🎙': 'mic',
  '💻': 'laptop', '🚧': 'construction', '🎉': 'party-popper', '🪧': 'signpost', '🌐': 'globe',
  '🏆': 'trophy', '📚': 'library', '🔔': 'bell', '📁': 'folder', '🏷': 'tag', '☕': 'coffee', '🔑': 'key-round', '🕹': 'joystick',
  '🎵': 'music', '♪': 'music', '📱': 'smartphone', '🔥': 'flame', '🔨': 'hammer', '📄': 'file-text', '🔇': 'volume-x',
  '🔈': 'volume-1', '🔊': 'volume-2', '🎬': 'clapperboard', '🗑': 'trash', '🔄': 'refresh', '🐶': 'dog', '🐱': 'cat', '🔍': 'search',
  '🔎': 'search', '🎲': 'dices', '🚪': 'log-out', '🔒': 'lock', '🔐': 'lock', '⏹': 'stop', '📦': 'package', '🏁': 'flag',
  '➕': 'plus', '📥': 'download', '👤': 'user', '📖': 'book-open', '🔕': 'bell-off', '🧍': 'user-round', '🪑': 'armchair',
  '📺': 'tv', '💣': 'bomb', '🚒': 'siren', '🐚': 'shell', '👷': 'hard-hat', '🪓': 'axe', '🏠': 'house', '🕰': 'clock',
  '📣': 'megaphone', '📯': 'megaphone', '🔁': 'repeat', '🎧': 'headphones', '📻': 'radio', '🛠': 'wrench', '🏗': 'construction',
  '🎥': 'video', '👀': 'eye', '🔭': 'scan-eye', '⌨': 'keyboard', '🧑': 'user', '🌀': 'rotate-cw', '❓': 'help', '⬆': 'arrow-up',
  '▶': 'play', '🗂': 'folder', '🚶': 'footprints', '🙅': 'ban', '🚭': 'ban', '🔝': 'arrow-up', '👍': 'circle-check',
};

/** Emoji the table has no icon for: the page drops them (a ladder, an ashtray). Listed so a new one gets a decision when it is added. */
export const UNDRAWN: readonly string[] = ['🏀', '🃏', '🚬', '🪜'];

/** An emoji (with its variation selector), or one of the plain symbols the office used as icons. */
const EMOJI = /(?![©®™])(?:\p{Extended_Pictographic}|[✓✕→↗⎇♪☰])[︎️]?[\u{1F3FB}-\u{1F3FF}]?/gu;

/** The icon for one emoji, if the table has it. */
export function emojiIcon(emoji: string): IconName | undefined {
  return EMOJI_ICON[emoji.replace(/[︎️]/g, '')];
}

export function hasEmoji(text: string): boolean {
  // search ignores the pattern's lastIndex, which a shared global pattern would carry over between calls.
  return text.search(EMOJI) >= 0;
}

/** `text` with its emoji taken out, and the space after each, for what can't hold an icon (a tooltip, a desktop notification). */
export function stripEmoji(text: string): string {
  return text.replace(new RegExp(`${EMOJI.source}\\s?`, 'gu'), '').replace(/\s{2,}/g, ' ').trim();
}

/** The icon `text` opens with, if it opens with an emoji that has one. */
export function leadingIcon(text: string): IconName | undefined {
  const first = text.match(new RegExp(`^\\s*(${EMOJI.source})`, 'u'));
  return first ? emojiIcon(first[1]) : undefined;
}

/**
 * Turns every emoji in the text under `root` into its icon (or removes it). Only text that has an emoji is
 * touched, so calling it on what's drawn already costs a scan. `size` is the icon's pixels.
 */
export function decorate(root: Node, size = 14) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const found: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (hasEmoji(n.nodeValue ?? '')) found.push(n as Text);
  for (const node of found) {
    const text = node.nodeValue ?? '';
    const out: (Node | string)[] = [];
    let at = 0;
    for (const m of text.matchAll(new RegExp(EMOJI))) {
      const before = text.slice(at, m.index);
      if (before) out.push(before);
      at = m.index + m[0].length;
      const name = emojiIcon(m[0]);
      // One space after an emoji is its gap from the words: an icon has its own margin, a dropped emoji needs none.
      if (text[at] === ' ') at++;
      if (name) out.push(icon(name, { size, className: 'emoji-icon' }));
    }
    const rest = text.slice(at);
    if (rest) out.push(rest);
    node.replaceWith(...out);
  }
}

/**
 * Keeps `el` free of emoji whatever writes into it: a hint drawn by any feature, the floor's name that
 * arrival.ts sets with textContent. The observer runs before the next paint, so no emoji is ever seen.
 */
export function watchEmoji(el: Element, size?: number) {
  const run = () => {
    if (!hasEmoji(el.textContent ?? '')) return;
    observer.disconnect();
    decorate(el, size);
    observer.observe(el, { childList: true, subtree: true, characterData: true });
  };
  const observer = new MutationObserver(run);
  observer.observe(el, { childList: true, subtree: true, characterData: true });
  run();
}

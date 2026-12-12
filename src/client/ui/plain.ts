// Words from the server or from sentences that still carry an emoji (what someone is doing, what a worker is on),
// shown in a list with the emoji left off: the interface draws its own icons (docs/界面设计.md).
const PICTOGRAPH = /[\p{Extended_Pictographic}‍️]/gu;

/** `text` without its emoji, and without the space or `·` that was left hanging beside one. */
export function withoutEmoji(text: string): string {
  return text.replace(PICTOGRAPH, '').replace(/\s{2,}/g, ' ').replace(/^[\s·]+|[\s·]+$/g, '');
}

/** Plain text for the dog's small bubble, even when the model returns Markdown. */
export function bubbleReply(raw: string): string {
  const text = raw
    .replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, '（$1）')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*[-+]\s+/gm, '')
    .replace(/[*_`~#>|\[\]\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const chars = Array.from(text);
  if (chars.length <= 60) return text;
  const prefix = chars.slice(0, 60);
  for (let i = prefix.length - 1; i >= 0; i--) {
    if (/[。！？.!?]/.test(prefix[i])) return prefix.slice(0, i + 1).join('').trimEnd();
  }
  return prefix.join('').trimEnd() + '……';
}

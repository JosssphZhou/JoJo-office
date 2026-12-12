/** Encode named keys for the full client's PTY; raw xterm data never passes through this encoder. */
export function terminalKeys(keys: string[]): string {
  if (!keys.length || keys.length > 64) throw new Error('keys');
  const simple: Record<string, string> = { enter: '\r', tab: '\t', esc: '\x1b', backspace: '\x7f', space: ' ' };
  const arrows: Record<string, string> = { up: 'A', down: 'B', right: 'C', left: 'D', home: 'H', end: 'F' };
  const numbers: Record<string, number> = { insert: 2, delete: 3, pageup: 5, pagedown: 6, f5: 15, f6: 17, f7: 18, f8: 19, f9: 20, f10: 21, f11: 23, f12: 24 };
  return keys.map(combo => {
    if (typeof combo !== 'string' || combo.length > 24) throw new Error('keys');
    const parts = combo.split('+'), key = parts.pop()!, mods = parts;
    if (mods.some((m, i) => !['ctrl', 'alt', 'shift'].includes(m) || mods.indexOf(m) !== i)) throw new Error('keys');
    const mod = 1 + (mods.includes('shift') ? 1 : 0) + (mods.includes('alt') ? 2 : 0) + (mods.includes('ctrl') ? 4 : 0);
    if (arrows[key]) return `\x1b[${mod === 1 ? '' : `1;${mod}`}${arrows[key]}`;
    if (numbers[key]) return `\x1b[${numbers[key]}${mod === 1 ? '' : `;${mod}`}~`;
    if (/^f[1-4]$/.test(key)) return mod === 1 ? `\x1bO${'PQRS'[Number(key[1]) - 1]}` : `\x1b[1;${mod}${'PQRS'[Number(key[1]) - 1]}`;
    if (key === 'tab' && mod === 2) return '\x1b[Z';
    if (key === 'tab' && mod !== 1 || key === 'backspace' && mods.some(m => m !== 'alt') || key === 'esc' && mod !== 1) return `\x1b[${simple[key].charCodeAt(0)};${mod}u`;
    if (key === 'enter' && mod !== 1) return `\x1b[13;${mod}u`;
    let data = simple[key] ?? (/^[!-~]$/.test(key) ? key : undefined);
    if (data === undefined) throw new Error('keys');
    // Extended combinations keep all modifiers (Ghostty/herdr understand CSI u).
    if (mods.includes('ctrl') && mods.includes('shift')) return `\x1b[${data.codePointAt(0)};${mod}u`;
    if (mods.includes('ctrl')) {
      const control: Record<string, number> = { ' ': 0, '@': 0, '2': 0, '[': 27, '3': 27, '\\': 28, '4': 28, ']': 29, '5': 29, '^': 30, '6': 30, '_': 31, '7': 31, '?': 127, '8': 127 };
      const byte = /^[a-zA-Z]$/.test(data) ? data.toLowerCase().charCodeAt(0) - 96 : control[data];
      if (byte === undefined) return `\x1b[${data.codePointAt(0)};${mod}u`;
      data = String.fromCharCode(byte);
    } else if (mods.includes('shift')) data = data.toUpperCase();
    return (mods.includes('alt') ? '\x1b' : '') + data;
  }).join('');
}

/** Translate xterm input into Herdr's own literal-text and logical-key commands. No shell parsing. */
const SEQUENCES: Record<string, string> = {
  '\x1b[A': 'up', '\x1b[B': 'down', '\x1b[C': 'right', '\x1b[D': 'left',
  '\x1bOA': 'up', '\x1bOB': 'down', '\x1bOC': 'right', '\x1bOD': 'left',
  '\x1b[Z': 'shift+tab',
  '\x1bOP': 'f1', '\x1bOQ': 'f2', '\x1bOR': 'f3', '\x1bOS': 'f4',
};
/** Keys herdr's send-keys refuses (0.9): they go as their xterm sequences, which the pane reads the same way whatever keyboard mode it asked for. */
const RAW = /^\x1b(?:\[[1-6]~|\[[HF]|O[HF])/;

/** The keyboard keys herdr names; anything else a key can be is one printable ASCII character. */
const NAMES = new Set(['enter', 'tab', 'esc', 'backspace', 'space', 'up', 'down', 'left', 'right', ...Array.from({ length: 12 }, (_, i) => `f${i + 1}`)]);
/** The paging keys, as `CSI <n> ~` (or `CSI H`/`F` for Home and End) with xterm's modifier parameter. */
const PAGING: Record<string, [string, string]> = { home: ['1', 'H'], end: ['1', 'F'], insert: ['2', '~'], delete: ['3', '~'], pageup: ['5', '~'], pagedown: ['6', '~'] };
const MODS = ['ctrl', 'alt', 'shift'] as const;
export const MAX_KEYS = 64;

export function inputCommands(pane: string, data: string): string[][] {
  if (!data || data.length > 16_384 || data.includes('\0')) throw new Error('Invalid terminal input');
  const commands: string[][] = [];
  const text = (s: string) => { if (s) commands.push(['pane', 'send-text', pane, s]); };
  const key = (s: string) => commands.push(['pane', 'send-keys', pane, s]);
  let literal = '';
  for (let i = 0; i < data.length;) {
    const c = data.charCodeAt(i);
    if (c >= 32 && c !== 127) { literal += data[i++]; continue; }
    // A paste keeps its marks, as Ghostty pastes into herdr: the pane takes it as one paste, not as typing.
    if (data.startsWith('\x1b[200~', i)) {
      const end = data.indexOf('\x1b[201~', i + 6);
      if (end < 0) throw new Error('Incomplete paste');
      literal += data.slice(i, end + 6); i = end + 6; continue;
    }
    const raw = RAW.exec(data.slice(i, i + 4));
    if (raw) { literal += raw[0]; i += raw[0].length; continue; }
    text(literal); literal = '';
    if (c === 27) {
      const seq = Object.keys(SEQUENCES).find(s => data.startsWith(s, i));
      if (seq) { key(SEQUENCES[seq]); i += seq.length; continue; }
      if (data[i + 1] === '[' || data[i + 1] === 'O') throw new Error('Unsupported terminal key');
      key('esc');
    } else if (c === 13 || c === 10) key('enter');
    else if (c === 9) key('tab');
    else if (c === 127 || c === 8) key('backspace');
    else if (c >= 1 && c <= 26) key(`ctrl+${String.fromCharCode(96 + c)}`);
    else throw new Error('Unsupported terminal key');
    i++;
  }
  text(literal);
  return commands;
}

/**
 * Keys by herdr name (`shift+enter`, `alt+b`, `ctrl+c`, `f5`, `pageup`), as the page reads them off
 * the keyboard (client live-terminal/keys.ts). Each is checked whole before anything is sent; the ones
 * in a row go in one `send-keys`, so herdr encodes them for the pane's own keyboard mode.
 */
export function keyCommands(pane: string, keys: string[]): string[][] {
  if (!keys.length || keys.length > MAX_KEYS) throw new Error('Invalid terminal keys');
  const commands: string[][] = [];
  for (const combo of keys) {
    if (typeof combo !== 'string' || combo.length > 24) throw new Error('Invalid terminal key');
    const parts = combo.split('+');
    const base = parts.pop()!, mods = parts;
    if (mods.some((m, i) => !MODS.includes(m as typeof MODS[number]) || mods.indexOf(m) !== i)) throw new Error('Invalid terminal key');
    const paging = PAGING[base];
    const last = commands.at(-1);
    if (paging) {
      const m = 1 + (mods.includes('shift') ? 1 : 0) + (mods.includes('alt') ? 2 : 0) + (mods.includes('ctrl') ? 4 : 0);
      const seq = m === 1 ? (paging[1] === '~' ? `\x1b[${paging[0]}~` : `\x1b[${paging[1]}`) : `\x1b[${paging[0]};${m}${paging[1]}`;
      if (last?.[1] === 'send-text') last[3] += seq; else commands.push(['pane', 'send-text', pane, seq]);
      continue;
    }
    if (!NAMES.has(base) && !/^[!-*,-~]$/.test(base)) throw new Error('Invalid terminal key');
    if (last?.[1] === 'send-keys') last.push(combo); else commands.push(['pane', 'send-keys', pane, combo]);
  }
  return commands;
}

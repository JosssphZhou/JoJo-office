/**
 * What a key pressed in the live terminal does, the way Ghostty (the boss's terminal, with
 * `macos-option-as-alt`) in front of herdr would have it: a herdr key name the server sends with
 * `pane send-keys` (herdr then encodes it the way the pane's program asked, CSI u for Claude Code),
 * one of Ghostty's own ⌘ actions, or nothing, which leaves text and Chinese input to xterm.
 */
export interface KeyLike {
  key: string; code: string;
  ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean;
  isComposing?: boolean; keyCode?: number;
}
export type KeyAction =
  | { send: string }
  /** ⌘Esc closes the window; the rest are Ghostty's ⌘C ⌘V ⌘A and ⌘= ⌘- ⌘0. `browser` leaves a ⌘ key to the page. */
  | { do: 'close' | 'copy' | 'paste' | 'all' | 'bigger' | 'smaller' | 'reset' | 'browser' }
  | undefined;

const NAMED: Record<string, string> = {
  Escape: 'esc', Enter: 'enter', Tab: 'tab', Backspace: 'backspace', Delete: 'delete', Insert: 'insert',
  Home: 'home', End: 'end', PageUp: 'pageup', PageDown: 'pagedown',
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
};
/** The US key under each punctuation `code`: Option and Ctrl change what `key` says, not where the finger is. */
const PUNCTUATION: Record<string, string> = {
  Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';',
  Quote: "'", Comma: ',', Period: '.', Slash: '/', Backquote: '`', Space: 'space',
};
/** Ghostty's default ⌘ bindings on macOS that type into the terminal (`ghostty +list-keybinds`). */
const META_SENDS: Record<string, string> = { ArrowLeft: 'ctrl+a', ArrowRight: 'ctrl+e', Backspace: 'ctrl+u' };
const META_DOES: Record<string, Exclude<KeyAction, undefined | { send: string }>['do']> = {
  Escape: 'close', KeyC: 'copy', KeyV: 'paste', KeyA: 'all', Equal: 'bigger', Minus: 'smaller', Digit0: 'reset',
};

const baseOf = (e: KeyLike): string | undefined => {
  if (/^F([1-9]|1[0-2])$/.test(e.key)) return e.key.toLowerCase();
  if (NAMED[e.key]) return NAMED[e.key];
  const letter = /^Key([A-Z])$/.exec(e.code);
  if (letter) return letter[1].toLowerCase();
  const digit = /^Digit(\d)$/.exec(e.code);
  if (digit) return digit[1];
  return PUNCTUATION[e.code];
};

export function keyAction(e: KeyLike): KeyAction {
  if (e.isComposing || e.keyCode === 229) return undefined;
  if (e.metaKey) {
    if (META_SENDS[e.key] && !e.ctrlKey && !e.altKey && !e.shiftKey) return { send: META_SENDS[e.key] };
    const action = META_DOES[e.key === 'Escape' ? 'Escape' : e.code];
    return { do: action && !e.ctrlKey && !e.altKey ? action : 'browser' };
  }
  // Ghostty binds ⌥← and ⌥→ to Esc b and Esc f, which herdr reads as Alt+B and Alt+F.
  if (e.altKey && !e.ctrlKey && !e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return { send: e.key === 'ArrowLeft' ? 'alt+b' : 'alt+f' };
  const base = baseOf(e);
  if (!base) return undefined;
  const named = base.length > 1 && base !== 'space';
  // Text (Shift included) is typed by xterm; a key that isn't text, or text with Ctrl or Alt held, is a herdr key.
  if (!named && !e.ctrlKey && !e.altKey) return undefined;
  const mods = [e.ctrlKey && 'ctrl', e.altKey && 'alt', e.shiftKey && 'shift'].filter(Boolean);
  return { send: [...mods, base].join('+') };
}

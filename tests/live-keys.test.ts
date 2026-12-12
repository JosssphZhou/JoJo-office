// The live terminal's keys, as Ghostty in front of herdr sends them: the browser key to a herdr key
// (features/live-terminal/keys.ts), and the herdr key to the herdr command (server live-terminal/input.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { keyAction, type KeyLike } from '../src/client/features/live-terminal/keys.js';
import { inputCommands, keyCommands } from '../src/server/live-terminal/input.js';

const CODES: Record<string, string> = { '-': 'Minus', '=': 'Equal', '[': 'BracketLeft', ']': 'BracketRight', '\\': 'Backslash', ';': 'Semicolon', "'": 'Quote', ',': 'Comma', '.': 'Period', '/': 'Slash', '`': 'Backquote', ' ': 'Space' };
const codeOf = (key: string) => /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : /^\d$/.test(key) ? `Digit${key}` : CODES[key] ?? key;
const key = (k: string, mods: Partial<KeyLike> = {}): KeyLike => ({ key: k, code: codeOf(k), ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...mods });

test('Esc, Tab and Shift+Tab go to the pane instead of leaving the terminal', () => {
  assert.deepEqual(keyAction(key('Escape')), { send: 'esc' });
  assert.deepEqual(keyAction(key('Tab')), { send: 'tab' });
  assert.deepEqual(keyAction(key('Tab', { shiftKey: true })), { send: 'shift+tab' });
  assert.deepEqual(keyAction(key('Enter', { shiftKey: true })), { send: 'shift+enter' }, 'herdr encodes it the way the pane asked (CSI u for Claude Code)');
});

test('Option is Alt (macos-option-as-alt), read from the key it sits on, not the letter macOS makes', () => {
  assert.deepEqual(keyAction(key('å', { altKey: true, code: 'KeyA' })), { send: 'alt+a' });
  assert.deepEqual(keyAction(key('Å', { altKey: true, shiftKey: true, code: 'KeyA' })), { send: 'alt+shift+a' });
  assert.deepEqual(keyAction(key('≥', { altKey: true, code: 'Period' })), { send: 'alt+.' });
  assert.deepEqual(keyAction(key('Backspace', { altKey: true })), { send: 'alt+backspace' });
});

test('Ctrl combinations, function keys and the paging keys', () => {
  assert.deepEqual(keyAction(key('c', { ctrlKey: true })), { send: 'ctrl+c' });
  assert.deepEqual(keyAction(key('[', { ctrlKey: true })), { send: 'ctrl+[' });
  assert.deepEqual(keyAction(key('A', { ctrlKey: true, shiftKey: true, code: 'KeyA' })), { send: 'ctrl+shift+a' });
  assert.deepEqual(keyAction(key(' ', { ctrlKey: true })), { send: 'ctrl+space' });
  assert.deepEqual(keyAction(key('F5')), { send: 'f5' });
  assert.deepEqual(keyAction(key('F12', { shiftKey: true })), { send: 'shift+f12' });
  for (const [k, name] of [['Home', 'home'], ['End', 'end'], ['PageUp', 'pageup'], ['PageDown', 'pagedown'], ['Insert', 'insert'], ['Delete', 'delete'], ['ArrowUp', 'up']]) {
    assert.deepEqual(keyAction(key(k)), { send: name });
  }
  assert.deepEqual(keyAction(key('ArrowLeft', { ctrlKey: true, shiftKey: true })), { send: 'ctrl+shift+left' });
});

test("Ghostty's own macOS bindings: ⌥← ⌥→ by word, ⌘← ⌘→ ⌘⌫ by line, ⌘C ⌘V ⌘A, ⌘= ⌘- ⌘0 for the font", () => {
  assert.deepEqual(keyAction(key('ArrowLeft', { altKey: true })), { send: 'alt+b' });
  assert.deepEqual(keyAction(key('ArrowRight', { altKey: true })), { send: 'alt+f' });
  assert.deepEqual(keyAction(key('ArrowLeft', { metaKey: true })), { send: 'ctrl+a' });
  assert.deepEqual(keyAction(key('ArrowRight', { metaKey: true })), { send: 'ctrl+e' });
  assert.deepEqual(keyAction(key('Backspace', { metaKey: true })), { send: 'ctrl+u' });
  assert.deepEqual(keyAction(key('c', { metaKey: true })), { do: 'copy' });
  assert.deepEqual(keyAction(key('v', { metaKey: true })), { do: 'paste' });
  assert.deepEqual(keyAction(key('a', { metaKey: true })), { do: 'all' });
  assert.deepEqual(keyAction(key('=', { metaKey: true })), { do: 'bigger' });
  assert.deepEqual(keyAction(key('-', { metaKey: true })), { do: 'smaller' });
  assert.deepEqual(keyAction(key('0', { metaKey: true })), { do: 'reset' });
});

test('⌘Esc closes the window; nothing a pane could want is taken for it', () => {
  assert.deepEqual(keyAction(key('Escape', { metaKey: true })), { do: 'close' });
  assert.deepEqual(keyAction(key(']', { ctrlKey: true })), { send: 'ctrl+]' }, 'Ctrl+] goes to the pane now');
});

test('text, Shift+letters and Chinese input are left to the terminal to type', () => {
  assert.equal(keyAction(key('a')), undefined);
  assert.equal(keyAction(key('A', { shiftKey: true, code: 'KeyA' })), undefined);
  assert.equal(keyAction(key(' ')), undefined);
  assert.equal(keyAction(key('Process', { isComposing: true, code: 'KeyN' })), undefined);
  assert.equal(keyAction(key('n', { keyCode: 229 })), undefined);
  assert.equal(keyAction(key('Shift', { shiftKey: true, code: 'ShiftLeft' })), undefined, 'a modifier on its own sends nothing');
});

test('Home, End, PageUp, PageDown, Insert and Delete reach the pane as their sequences (herdr send-keys refuses them)', () => {
  assert.deepEqual(keyCommands('w1:p1', ['home', 'end', 'pageup', 'pagedown', 'insert', 'delete', 'shift+end', 'ctrl+pageup']), [
    ['pane', 'send-text', 'w1:p1', '\x1b[H\x1b[F\x1b[5~\x1b[6~\x1b[2~\x1b[3~\x1b[1;2F\x1b[5;5~'],
  ]);
  // The same keys as xterm writes them (the buttons and older pages) no longer fail the input.
  assert.deepEqual(inputCommands('w1:p1', '\x1b[H\x1b[5~\x1b[3~'), [['pane', 'send-text', 'w1:p1', '\x1b[H\x1b[5~\x1b[3~']]);
});

test('herdr keys go out together in one send-keys, in order with the sequences', () => {
  assert.deepEqual(keyCommands('w1:p1', ['esc', 'shift+enter', 'alt+x', 'home', 'ctrl+c', 'f5']), [
    ['pane', 'send-keys', 'w1:p1', 'esc', 'shift+enter', 'alt+x'],
    ['pane', 'send-text', 'w1:p1', '\x1b[H'],
    ['pane', 'send-keys', 'w1:p1', 'ctrl+c', 'f5'],
  ]);
});

test('anything that is not a key is refused whole', () => {
  for (const bad of [['rm -rf /'], ['prefix+c'], ['ctrl+'], ['super+t'], ['ctrl+ctrl+c'], ['enter', 'hyper+x'], [''], ['f13'], ['+'], ['alt+é']]) {
    assert.throws(() => keyCommands('w1:p1', bad), bad.join(','));
  }
  assert.throws(() => keyCommands('w1:p1', Array(65).fill('a')), 'at most 64 keys at once');
});

test('a paste keeps its bracketed-paste marks, the way Ghostty pastes into herdr', () => {
  assert.deepEqual(inputCommands('w1:p1', '\x1b[200~line 1\rline 2\x1b[201~'), [['pane', 'send-text', 'w1:p1', '\x1b[200~line 1\rline 2\x1b[201~']]);
});

// What a key is called on a button or in a hint, from its KeyboardEvent.code: "V" for KeyV, "Caps Lock"
// for CapsLock. A code with no name of its own is shown as it is.
const NAMES: Record<string, string> = {
  Space: 'Space',
  Backquote: '`',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  CapsLock: 'Caps Lock',
  ShiftLeft: 'Left Shift',
  ShiftRight: 'Right Shift',
  ControlLeft: 'Left Ctrl',
  ControlRight: 'Right Ctrl',
  AltLeft: 'Left Alt',
  AltRight: 'Right Alt',
};

export function keyName(code: string): string {
  return NAMES[code] ?? code.replace(/^Key([A-Z])$/, '$1').replace(/^Digit(\d)$/, '$1').replace(/^Numpad(.+)$/, 'Num $1').replace(/^Arrow(.+)$/, '$1');
}

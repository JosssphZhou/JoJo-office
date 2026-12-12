import headless from '@xterm/headless';
import type { LiveFrame } from '../../shared/protocol/live-terminal.js';
import type { ScreenFrame } from '../visitor/demo/terminal.js';
/** Render an ANSI snapshot for the little laptops without a PTY, shell or source controller. */
export function renderScreen(frame: LiveFrame, done: (screen: ScreenFrame) => void) {
  const term = new headless.Terminal({
    cols: frame.cols,
    rows: frame.rows,
    scrollback: 0,
    allowProposedApi: true,
  });
  term.write(frame.data, () => {
    const b = term.buffer.active,
      lines: ScreenFrame['lines'] = {};
    for (let row = 0; row < frame.rows; row++)
      lines[row] = [[b.getLine(b.viewportY + row)?.translateToString(true) ?? '', -1, -1, 0]];
    done({
      cols: frame.cols,
      rows: frame.rows,
      lines,
      full: true,
      cursor: [b.cursorX, b.cursorY],
    });
    term.dispose();
  });
}

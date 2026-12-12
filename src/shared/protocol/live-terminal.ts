/** A Herdr-rendered ANSI frame, at the pane's own size. Observe never takes over or resizes the source pane. */
export interface LiveFrame {
  data: string; cols: number; rows: number; full: boolean;
}
export type LiveTerminalClientMsg =
  | { t: 'live.open'; workerId: string }
  | { t: 'live.close' }
  /** The wheel on the open terminal, in lines (up when negative), or back to the pane's bottom. herdr routes it as it routes Ghostty's wheel. */
  | { t: 'live.scroll'; workerId: string; lines?: number; bottom?: boolean }
  /** One piece of an image the page was given (pasted or dropped), to be pasted into the pane as a file. Pieces come in order, `seq` from 0; `mime` is read on the first. */
  | { t: 'live.image'; workerId: string; seq: number; last: boolean; mime: string; data: string }
  | { t: 'live.watch'; workerIds: string[] }
  /** Text as xterm types and pastes it (`data`), or keys by herdr name (`keys`: `shift+enter`, `alt+b`, `pageup`). */
  | { t: 'live.input'; workerId: string; data?: string; keys?: string[] };
export type LiveTerminalServerMsg =
  | ({ t: 'live.frame'; workerId: string } & LiveFrame)
  | { t: 'live.imaged'; workerId: string; ok: boolean; reason?: 'type' | 'size' | 'failed' }
  /** How many lines the open pane is scrolled up from its bottom (0 at the bottom, following new output). */
  | { t: 'live.scrolled'; workerId: string; away: number }
  | { t: 'live.closed'; workerId: string; reason: 'unavailable' | 'input' | 'slow' };

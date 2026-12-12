// The herdr commands the office issues beyond listing and reading, as argument lists. They are three of
// the ways the office acts on herdr (see docs/herdr-接入约定.md, "写入的边界"): bringing a pane to the
// front, typing what the boss wrote on a staff card into a pane, and typing a letter from the letter slot
// into the main conversation's pane (herdr/mailbox.ts, with the same two commands as a reply). The live
// terminal's input is the fourth, in live-terminal/. The counselor's prompt (server/counselor) is the fifth.
// Tests check these lists.

/** Brings the agent's pane to the front: its workspace, its tab, and the pane itself. (`herdr pane focus` only moves between neighbours.) */
export const focusCommand = (paneId: string): string[] => ['agent', 'focus', paneId];

/** Types text into a pane without pressing anything. */
export const typeCommand = (paneId: string, text: string): string[] => ['pane', 'send-text', paneId, text];

/** Presses Return in a pane. */
export const enterCommand = (paneId: string): string[] => ['pane', 'send-keys', paneId, 'Enter'];

/** Submits a prompt to an agent's pane (herdr refuses it while the agent is blocked on a question). */
export const promptCommand = (paneId: string, text: string): string[] => ['agent', 'prompt', paneId, text];

/** One agent's current state (status and the counter that moves whenever it changes). */
export const stateCommand = (paneId: string): string[] => ['agent', 'get', paneId];

/** A pane's last lines as plain text. */
export const tailCommand = (paneId: string, lines: number): string[] => ['pane', 'read', paneId, '--source', 'recent', '--lines', String(lines)];

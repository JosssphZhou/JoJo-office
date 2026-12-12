import { execFile } from 'node:child_process';

export interface Size { cols: number; rows: number }
export type Exec = (file: string, args: string[]) => Promise<string>;
/** The exact size of a pane's terminal, or undefined when it can't be read. */
export type PtySize = (pane: string) => Promise<Size | undefined>;

const exec: Exec = (file, args) => new Promise((resolve, reject) => {
  execFile(file, args, { timeout: 3000, maxBuffer: 1 << 20 }, (err, out) => err ? reject(err) : resolve(out));
});

/** The pane's size, as its tab lays it out, or undefined when `herdr pane layout` didn't list it. */
export function paneSize(layout: string, pane: string): Size | undefined {
  try {
    const rect = JSON.parse(layout)?.result?.layout?.panes?.find((p: { pane_id?: string }) => p.pane_id === pane)?.rect;
    return Number.isInteger(rect?.width) && Number.isInteger(rect?.height) && rect.width > 0 && rect.height > 0 ? { cols: rect.width, rows: rect.height } : undefined;
  } catch { return undefined; }
}

/** How many lines the pane is scrolled up from its bottom, out of `herdr pane get`. */
export const offsetOf = (get: string): number | undefined => {
  try {
    const n = JSON.parse(get)?.result?.pane?.scroll?.offset_from_bottom;
    return Number.isInteger(n) && n >= 0 ? n : undefined;
  } catch { return undefined; }
};

/**
 * The pane's terminal size as its programs see it. The layout rectangle is not it: herdr keeps a
 * column of it for the pane's scrollbar (and borders when the tab is split), and a controller of the
 * wrong size would resize the pane under the boss. So it is read off the terminal device itself:
 * the shell's tty (`herdr pane process-info` through `herdr`, the office's own way of running herdr, then
 * `ps`), then `stty size`, which only reads it.
 */
export async function ptySize(pane: string, herdr: (args: string[]) => Promise<string>, run: Exec = exec): Promise<Size | undefined> {
  try {
    const pid = JSON.parse(await herdr(['pane', 'process-info', '--pane', pane]))?.result?.process_info?.shell_pid;
    if (!Number.isInteger(pid) || pid <= 0) return undefined;
    const tty = (await run('ps', ['-o', 'tty=', '-p', String(pid)])).trim();
    if (!/^(?:ttys?\d+|pts\/\d+)$/.test(tty)) return undefined;
    const [rows, cols] = (await run('stty', [process.platform === 'darwin' ? '-f' : '-F', `/dev/${tty}`, 'size'])).trim().split(/\s+/).map(Number);
    return Number.isInteger(cols) && Number.isInteger(rows) && cols > 0 && rows > 0 && cols <= 1000 && rows <= 500 ? { cols, rows } : undefined;
  } catch { return undefined; }
}

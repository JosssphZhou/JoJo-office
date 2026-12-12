import { execFile } from 'node:child_process';

/** System input idle time in milliseconds. An unreadable value is never treated as activity. */
export function readHidIdle(): Promise<number> {
  return new Promise((resolve, reject) => {
    execFile('/usr/sbin/ioreg', ['-c', 'IOHIDSystem'], { timeout: 5000, maxBuffer: 2 << 20 }, (err, stdout) => {
      if (err) return reject(err);
      const match = /"HIDIdleTime"\s*=\s*(\d+)/.exec(stdout);
      const ms = match ? Number(match[1]) / 1_000_000 : NaN;
      if (!Number.isFinite(ms) || ms < 0) return reject(new Error('HIDIdleTime unavailable'));
      resolve(ms);
    });
  });
}

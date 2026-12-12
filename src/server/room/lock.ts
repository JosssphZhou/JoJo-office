import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const lockPath = (dir: string) => path.join(dir, 'room.pid');
export function ensureStopped(dir: string) {
  const file = lockPath(dir);
  if (!existsSync(file)) return;
  const pid = Number(readFileSync(file, 'utf8').trim());
  if (!Number.isSafeInteger(pid) || pid <= 0) throw Error('Invalid room.pid; inspect the state directory');
  try {
    process.kill(pid, 0);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ESRCH') {
      unlinkSync(file);
      return;
    }
    throw Error('Room state is in use; stop the room service first');
  }
  throw Error('Room state is in use; stop the room service first');
}
/** A second process must never overwrite a running room's in-memory membership store. */
export function lockRoom(dir: string) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  ensureStopped(dir);
  const file = lockPath(dir);
  writeFileSync(file, String(process.pid), { mode: 0o600, flag: 'wx' });
  return () => {
    if (existsSync(file) && readFileSync(file, 'utf8').trim() === String(process.pid)) unlinkSync(file);
  };
}

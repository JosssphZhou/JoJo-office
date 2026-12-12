import { readStatus } from '../away/file.js';

/** Unknown presence keeps the existing frequency. Only a valid away state slows an empty floor. */
export function bossPresence(file: string | undefined): () => boolean {
  return () => {
    if (!file) return true;
    try {
      const status = readStatus(file);
      return !status || status.state === 'here';
    } catch { return true; }
  };
}

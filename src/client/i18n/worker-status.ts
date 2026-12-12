import type { WorkerStatus } from '../../shared/protocol';
import { tr } from './index';
export const STATUS_KEYS: Record<WorkerStatus, string> = {
  starting: '⏳ STARTING', idle: '💬 READY', working: '⌨️ WORKING',
  needs_input: '🙋 NEEDS YOU', done: '✅ DONE', exited: '💤 ASLEEP', offline: '💤 ASLEEP',
};
export const statusText = (status: WorkerStatus): string => tr(STATUS_KEYS[status]);

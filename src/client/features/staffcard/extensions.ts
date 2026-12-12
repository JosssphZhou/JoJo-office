import type { WorkerInfo } from '../../../shared/protocol';

/** A feature-owned row. The card only mounts, updates and releases it. */
export interface StaffCardExtension {
  el: HTMLElement;
  update(worker: WorkerInfo): void;
  dispose(): void;
}
const factories = new Set<(worker: WorkerInfo) => StaffCardExtension | undefined>();
export function registerStaffCardExtension(factory: (worker: WorkerInfo) => StaffCardExtension | undefined) {
  factories.add(factory);
  return () => factories.delete(factory);
}
export const staffCardExtensions = (worker: WorkerInfo): StaffCardExtension[] => [...factories].flatMap(factory => factory(worker) ?? []);

import type { MachineState } from '../../shared/protocol';
import { trf } from '../i18n';

/** What the hire dialogs warn while the machine is under pressure. */
export const pressureNote = (s: MachineState): string | undefined => (s.pressure ? trf("This machine is under pressure: {0}", s.pressure) : undefined);

import type { FloorInfo } from '../../shared/protocol';
import { tr } from '../i18n';

/** Translate only built-in places; project names remain the owner's configured names. */
export function floorTitle(floor: Pick<FloorInfo, 'id' | 'name'>): string {
  return floor.id === 'herdr-all' ? tr('Lobby') : floor.id === 'herdr-other' ? tr('Other') : floor.name;
}
/** A herdr floor's name is all it shows (a project, 其他, or the lobby), so it gets no line under it. */
export function floorDescription(floor: FloorInfo): string {
  if (floor.about) return floor.about;
  return floor.addedBy !== 'herdr' ? floor.repo ?? floor.dir : '';
}

import { tr, trf } from '../i18n';
import { CASTLE_FLOOR } from '../../shared/castle';
/** The tab's title, the same in the 3D office and the 2D view (/lite). No three.js here: the 2D view imports it. */
import { waitingOnSomeone } from '../notify';
import { store } from '../state';
import { floorTitle } from './project-floors';

/** The tab title counts the workers waiting on someone, on every floor, so you can see them from another tab. */
export function renderTitle() {
  const name = store.floor === CASTLE_FLOOR ? tr('Underground castle') : store.project ? floorTitle({ id: store.floor ?? '', name: store.project.name }) : undefined;
  const elsewhere = store.floors.reduce((n, f) => n + (f.id === store.floor ? 0 : f.waiting), 0);
  const waiting = [...store.workers.values()].filter(waitingOnSomeone).length + elsewhere;
  document.title = trf("{0}{1}Agent Office", waiting ? `(${waiting}) ` : '', name ? `${name}\u2003` : '');
}

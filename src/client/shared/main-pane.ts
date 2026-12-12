import { MAIN_PANE_NAME } from '../../shared/protocol/herdr';
import { tr } from '../i18n';

type PaneIdentity = { name: string; mainPane?: boolean };

/** Real herdr workers carry identity; the visitor demo retains its authored main conversation. */
export const isMainPane = (w: PaneIdentity): boolean => w.mainPane ?? (w.name === MAIN_PANE_NAME || w.name === tr('Main chat'));

/** Only the recognized main conversation gets a translated name. */
export const displayWorker = <W extends PaneIdentity>(w: W): W => (isMainPane(w) ? { ...w, name: tr('Main chat') } : w);

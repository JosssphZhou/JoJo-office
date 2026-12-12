// The fixed lists ⚙️ Settings is made of (see settings.ts): its categories, the camera views, the holiday themes
// and who a setting is for. Icons come from the kit (see kit/icons.ts).
import { tr } from '../i18n';
import type { ThemePick } from '../../shared/protocol';
import type { ViewMode } from '../state';
import type { IconName } from './kit/icons';

export const VIEWS: [ViewMode, IconName, string][] = [
  ['first', 'eye', tr("First person")],
  ['third', 'video', tr("Third person")],
];

export const THEME_LABEL: Record<ThemePick, string> = { auto: tr("By the calendar"), halloween: tr("Halloween"), christmas: tr("Christmas"), off: tr("Off") };

/** The categories down the side of Settings. */
export type SettingsPane = 'you' | 'sound' | 'notify' | 'building' | 'workers';

export const PANES: { id: SettingsPane; icon: IconName; label: string }[] = [
  { id: 'you', icon: 'user-round', label: tr("You") },
  { id: 'sound', icon: 'volume-2', label: tr("Sound & voice") },
  { id: 'notify', icon: 'bell', label: tr("Notifications") },
  { id: 'building', icon: 'building', label: tr("Building") },
  { id: 'workers', icon: 'bot', label: tr("Workers") },
];

/** Who a setting is for, shown by its name: some are yours alone, some the whole office's. */
export type Scope = 'you' | 'floor' | 'office';
export const SCOPE: Record<Scope, string> = {
  you: tr("Just you"),
  floor: tr("This floor"),
  office: tr("Everyone"),
};

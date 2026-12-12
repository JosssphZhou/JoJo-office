import type { Settings } from '../state';

/** Features add personal settings without making the settings shell depend on them. */
export interface PersonalSetting { title: string; body: Node[] }
/** What a section gets of the Settings window it is in: your settings as they are now, and changing some of them. */
export interface SettingsApi { get(): Settings; change(some: Partial<Settings>): void }
/** The category a section shows in. */
export type PersonalPane = 'you' | 'sound';
const personal: { pane: PersonalPane; section: (api: SettingsApi) => PersonalSetting }[] = [];
export function registerPersonalSetting(section: (api: SettingsApi) => PersonalSetting, pane: PersonalPane = 'you') { personal.push({ pane, section }); }
export function personalSettings(api: SettingsApi, pane: PersonalPane = 'you'): PersonalSetting[] { return personal.filter((p) => p.pane === pane).map((p) => p.section(api)); }

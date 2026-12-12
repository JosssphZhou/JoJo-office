/**
 * The Pings card in Settings' sound page: how loud they are, whether you see them at all (see
 * state/ping-prefs.ts), and, on the computer the office runs on, whether to use the pictures and
 * sounds of a game installed there (the office finds and unpacks them: see server/ping/local-assets.ts).
 */
import { tr } from '../../i18n';
import { visiting } from '../../shared/visitor';
import { h } from '../../ui/dom';
import { withIcon } from '../../ui/kit';
import { choiceRow } from '../../ui/settings-rows';
import type { PersonalSetting } from '../../ui/settings-sections';
import { pingPrefs, setPingPrefs } from '../../state/ping-prefs';

/** What the office says of the game's files (GET and POST /ping-assets/local). */
interface LocalState {
  enabled: boolean;
  pingAssets: boolean;
  source: 'personal' | 'game' | 'default';
  status: 'off' | 'ready' | 'missing' | 'failed';
}

const LOCAL = '/ping-assets/local';

export interface PingSettingDeps {
  /** Plays a ping at the volume just picked. */
  preview(): void;
  /** The office's files changed: the original ones, or our own. */
  useOriginal(on: boolean): void;
}

/** The line under the switch: what came of turning it on, or nothing to say. */
function localNote(s: LocalState): string {
  if (!s.enabled) return '';
  if (s.status === 'missing') return tr('No game found on this computer, using our own');
  if (s.status === 'failed' || !s.pingAssets) return tr("Couldn't unpack the game's files, using our own");
  return '';
}

/**
 * The switch for the game's files. Only on the computer the office runs on (the office refuses anyone
 * else) and never for a visitor; not at all where the office was started with files of its own
 * (AGENT_OFFICE_PING_ASSETS), which always win.
 */
function localSetting(deps: PingSettingDeps): HTMLElement {
  const block = h('div.ping-setting', { hidden: true });
  if (visiting()) return block;
  let state: LocalState | null = null;
  let busy = false;
  const note = h('p.ui-note');
  const chips = ([true, false] as const).map((on) => h('button.ui-chip', { type: 'button', role: 'radio', onclick: () => void turn(on) }, ...withIcon(on ? 'check' : 'ban', on ? tr('On') : tr('Off'))));
  const row = h('div.ui-seg', { role: 'radiogroup', 'aria-label': tr('Use local game files') }, ...chips);
  const paint = () => {
    chips.forEach((b, i) => {
      const picked = !!state?.enabled === (i === 0);
      b.classList.toggle('on', picked);
      b.setAttribute('aria-checked', String(picked));
      b.disabled = busy;
    });
    note.textContent = busy ? tr('Unpacking') : state ? localNote(state) : '';
    note.hidden = !note.textContent;
    note.classList.toggle('bad', !busy && !!note.textContent);
  };
  async function turn(on: boolean) {
    if (busy || !state || state.enabled === on) return;
    const was = state;
    state = { ...state, enabled: on };
    busy = true;
    paint();
    try {
      const res = await fetch(LOCAL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ enabled: on }) });
      state = res.ok ? ((await res.json()) as LocalState) : was;
    } catch {
      state = was;
    }
    busy = false;
    deps.useOriginal(state.pingAssets);
    paint();
  }
  block.append(h('label.ui-label', {}, tr('Use local game files')), row, note);
  void fetch(LOCAL, { cache: 'no-store' })
    .then((res) => (res.ok ? (res.json() as Promise<LocalState>) : null))
    .then((s) => {
      // Another computer, or files of the office's own: there's nothing to switch here.
      if (!s || s.source === 'personal') return;
      state = s;
      block.hidden = false;
      deps.useOriginal(s.pingAssets);
      paint();
    })
    .catch(() => {});
  return block;
}

export function pingSetting(deps: PingSettingDeps): PersonalSetting {
  const slider = h('input.ui-range', { type: 'range', min: 0, max: 100, step: 1, 'aria-label': tr('Ping volume') }) as HTMLInputElement;
  const pct = h('span.vol-pct');
  const paint = () => {
    const v = pingPrefs().volume;
    slider.value = String(v);
    slider.style.setProperty('--fill', `${v}%`);
    pct.textContent = `${v}%`;
  };
  paint();
  slider.addEventListener('input', () => {
    setPingPrefs({ volume: Number(slider.value) });
    paint();
  });
  slider.addEventListener('change', deps.preview);
  const show = choiceRow(tr('Show pings'), [[true, tr('On'), 'eye'], [false, tr('Off'), 'eye-off']], () => pingPrefs().show, (on) => setPingPrefs({ show: on }));
  return {
    title: tr('Pings'),
    body: [
      h('div.ping-setting', {}, h('label.ui-label', {}, tr('Ping volume')), h('div.volume', {}, slider, pct)),
      h('div.ping-setting', {}, h('label.ui-label', {}, tr('Show pings')), show),
      localSetting(deps),
    ],
  };
}

// Settings → Sound & voice → Voice chat: which microphone, how you talk (a key held down, or an open
// mic that sends only what's loud enough), the key, the open mic's gate with a live meter, and the mute.
// The browser is asked for the microphone only when you press Test here or talk for the first time.
import './settings-voice.css';
import { tr, trf } from '../i18n';
import { DEFAULT_TALK_KEY } from '../state';
import { gateLevel, type Voice } from '../voice';
import { h } from './dom';
import { withIcon } from './kit';
import { keyName } from './keyname';
import { choiceRow } from './settings-rows';
import type { PersonalSetting, SettingsApi } from './settings-sections';

/** A key press is being waited for to become the talk key: it isn't a press of the talk key itself (see features/voice). */
let capturing = false;
export const capturingKey = (): boolean => capturing;

/** Keys that are never the talk key, whatever else the office binds: walking, running and jumping, and the ones windows and menus take. */
const RESERVED = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight', 'Escape', 'Enter', 'Tab', 'MetaLeft', 'MetaRight', 'KeyM']);

export interface VoiceSettingDeps {
  /** Joins voice, which is when the browser asks for the microphone. False when it gave none. */
  join(): Promise<boolean>;
  /** Whether the office has a use of its own for a key. */
  claims(code: string): boolean;
}

/** How much of the meter a level fills: quiet sounds get more room than a linear scale would give them. */
const meterShare = (level: number): number => Math.min(1, Math.sqrt(Math.max(0, level) / 0.25));

export function voiceSetting(voice: Voice, api: SettingsApi, deps: VoiceSettingDeps): PersonalSetting {
  const s = () => api.get();

  // ---- Which microphone ----
  const devices = h('select.ui-input', { 'aria-label': tr("Microphone") }) as HTMLSelectElement;
  const test = h('button.ui-btn', { type: 'button' });
  const state = h('p.ui-note');
  async function paintDevices() {
    const [list, permission] = await Promise.all([voice.microphones(), voice.micPermission()]);
    const named = list.filter((d) => d.label);
    devices.replaceChildren(h('option', { value: '' }, tr("The browser's default microphone")), ...named.map((d) => h('option', { value: d.id }, d.label)));
    devices.value = named.some((d) => d.id === s().micDevice) ? s().micDevice : '';
    devices.disabled = !named.length;
    const denied = permission === 'denied' || voice.micProblem === 'denied';
    test.replaceChildren(...withIcon('mic', voice.inVoice ? tr("Leave voice") : denied ? tr("Try again") : named.length ? tr("Join voice") : tr("Allow the microphone")));
    state.classList.toggle('bad', denied || voice.micProblem === 'missing' || voice.micProblem === 'insecure');
    state.textContent = denied
      ? tr("The browser is blocking the microphone")
      : voice.micProblem === 'missing'
        ? tr("No microphone was found on this computer")
        : voice.micProblem === 'insecure'
          ? tr("Voice needs HTTPS or localhost")
          : voice.inVoice
            ? tr("You are in voice with this microphone")
            : named.length
              ? tr("Microphone allowed")
              : '';
  }
  devices.addEventListener('change', () => api.change({ micDevice: devices.value }));
  test.addEventListener('click', async () => {
    if (voice.inVoice) voice.leaveVoice();
    else await deps.join();
    void paintDevices();
  });

  // ---- How you talk ----
  const talkKey = h('button.ui-btn.voice-key', { type: 'button' });
  const resetKey = h('button.ui-btn.ghost', { type: 'button' }, tr("Back to V"));
  const keyNote = h('p.ui-note');
  const keyBlock = h('div.voice-block', {}, h('label.ui-label', {}, tr("Talk key")), h('div.ui-field-row', {}, talkKey, resetKey), keyNote);
  const gate = h('input.ui-range', { type: 'range', min: 0, max: 100, step: 1, 'aria-label': tr("Voice detection") }) as HTMLInputElement;
  const fill = h('span.voice-meter-fill');
  const mark = h('span.voice-meter-mark');
  const meter = h('div.voice-meter', { role: 'img', 'aria-label': tr("Microphone level") }, fill, mark);
  const gateBlock = h('div.voice-block', {}, h('label.ui-label', {}, tr("Voice detection")), h('div.ui-field-row', {}, gate), meter);

  function paintMode() {
    const ptt = s().pushToTalk;
    keyBlock.classList.toggle('ui-hidden', !ptt);
    gateBlock.classList.toggle('ui-hidden', ptt);
    talkKey.textContent = capturing ? tr("Press a key") : keyName(s().talkKey);
    talkKey.classList.toggle('on', capturing);
    resetKey.classList.toggle('ui-hidden', s().talkKey === DEFAULT_TALK_KEY);
    if (!capturing) keyNote.textContent = '';
    const v = Math.round(s().micGate * 100);
    gate.value = String(v);
    gate.style.setProperty('--fill', `${v}%`);
    mark.style.left = `${meterShare(gateLevel(s().micGate)) * 100}%`;
  }
  const mode = choiceRow<boolean>(tr("How you talk"), [[true, tr("Push to talk"), 'hand'], [false, tr("Open mic"), 'mic']], () => s().pushToTalk, (pushToTalk) => {
    api.change({ pushToTalk });
    paintMode();
  });

  // The next key pressed becomes the talk key. Esc keeps the one there was.
  const onKey = (e: KeyboardEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.code === 'Escape') return stopCapture();
    if (RESERVED.has(e.code) || deps.claims(e.code)) {
      keyNote.textContent = trf("{0} is already taken", keyName(e.code));
      keyNote.classList.add('bad');
      return;
    }
    api.change({ talkKey: e.code });
    stopCapture();
  };
  function stopCapture() {
    capturing = false;
    window.removeEventListener('keydown', onKey, true);
    keyNote.classList.remove('bad');
    paintMode();
  }
  talkKey.addEventListener('click', () => {
    if (capturing) return stopCapture();
    capturing = true;
    window.addEventListener('keydown', onKey, true);
    keyNote.textContent = tr("Press a key");
    paintMode();
  });
  resetKey.addEventListener('click', () => {
    api.change({ talkKey: DEFAULT_TALK_KEY });
    paintMode();
  });
  gate.addEventListener('input', () => {
    api.change({ micGate: Number(gate.value) / 100 });
    paintMode();
  });

  // ---- The mute ----
  const mute = h('button.ui-switch', { type: 'button', role: 'switch', 'aria-label': tr("Turn the microphone off") }) as HTMLButtonElement;
  const muteRow = h('div.ui-field-row.voice-mute', {}, mute, h('span', {}, tr("Turn the microphone off")), h('span.ui-kbd', {}, 'M'));
  const paintMute = () => mute.setAttribute('aria-checked', String(voice.micOff));
  mute.addEventListener('click', () => voice.toggleMute());

  const root = h('div.voice-setting', {}, h('label.ui-label', {}, tr("Microphone")), h('div.ui-field-row', {}, devices, test), state, h('label.ui-label.voice-gap', {}, tr("How you talk")), mode, keyBlock, gateBlock, muteRow);

  // Follows the microphone while the window is open, and lets go of it once the window has closed.
  const off = voice.onChange(() => {
    paintMute();
    paintMode();
    void paintDevices();
  });
  let shown = false;
  const timer = window.setInterval(() => {
    if (!root.isConnected) {
      if (!shown) return;
      window.clearInterval(timer);
      off();
      if (capturing) stopCapture();
      return;
    }
    shown = true;
    fill.style.width = `${meterShare(voice.micLevel) * 100}%`;
    fill.classList.toggle('open', voice.micLevel >= gateLevel(s().micGate));
  }, 80);
  paintMute();
  paintMode();
  void paintDevices();
  return { title: tr("Voice chat"), body: [root] };
}

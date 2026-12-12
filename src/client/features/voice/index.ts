import { tr, trf } from '../../i18n';
/**
 * Voice and screen sharing: the talk key (V until you pick another) joins voice the first time, which is
 * when the browser asks for the microphone, and is held down to talk after that; with an open mic you are
 * heard whenever you speak. M switches your microphone off and on. Also sharing your screen, the shared
 * screens' thumbnails, watching one full screen, and which of them is up on the office TV. How you talk is
 * picked in Settings (ui/settings-voice.ts).
 */
import type { Ctx } from '../../core/context';
import { isTyping } from '../../player';
import { store } from '../../state';
import { visiting } from '../../shared/visitor';
import { $, h, openModal, toast } from '../../ui/dom';
import { registerPersonalSetting } from '../../ui/settings-sections';
import { capturingKey, voiceSetting } from '../../ui/settings-voice';
import { screenPermission } from './screen-permission';

export interface VoiceDeps {
  /** The office TV, which shows a screen someone's sharing (see features/tv). */
  tv: { show(stream: MediaStream | null): void; notice(line: string | null, ms?: number): void };
}

/** Registers V and M, voice's messages, and listens for V coming up (captured) and the window losing focus. */
export function installVoice(ctx: Ctx, deps: VoiceDeps) {
  const { voice } = ctx;
  ctx.messages.on('voice.config', config => voice.configureRoom(config));

  const { settings } = ctx;
  voice.configure({ pushToTalk: settings.pushToTalk, device: settings.micDevice, gate: settings.micGate });

  async function toggleVoice() {
    if (voice.inVoice) voice.leaveVoice();
    else await joinVoice();
  }

  /** Joins voice: the browser asks for the microphone here, and nowhere before. False when it gave none (you can still hear everyone). */
  async function joinVoice(): Promise<boolean> {
    const err = await voice.joinVoice();
    if (err) toast(err, 'warn');
    else toast(tr("In voice"));
    return !err;
  }

  // The talk key, wherever the page has the keyboard and nobody is typing: the first press joins voice,
  // and with push to talk you're heard for as long as it's held (and it's still down once the microphone is there).
  let held = false;
  let saidOffAt = 0;
  async function talk() {
    if (!voice.inVoice && (!(await joinVoice()) || !held)) return;
    if (voice.startTalking() || !settings.pushToTalk || !voice.micOff || Date.now() - saidOffAt < 4000) return;
    saidOffAt = Date.now();
    toast(tr("Microphone off"), 'warn');
  }
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.code !== settings.talkKey || e.repeat || e.metaKey || e.ctrlKey || e.altKey || isTyping(e) || capturingKey()) return;
      held = true;
      void talk();
    },
    true,
  );
  // Letting go stops it, wherever the key comes up: a window or a terminal opened meanwhile, or another
  // app (the browser never says the key came up there).
  const letGo = () => {
    held = false;
    voice.stopTalking();
  };
  window.addEventListener('keyup', (e) => e.code === settings.talkKey && letGo(), true);
  window.addEventListener('blur', letGo);
  ctx.keys.bind({
    code: 'KeyM',
    run: () => {
      voice.toggleMute();
      if (voice.inVoice) toast(voice.micOff ? tr("Microphone off") : tr("Microphone on"));
    },
  });
  registerPersonalSetting((api) => voiceSetting(voice, api, { join: joinVoice, claims: (code) => ctx.keys.claims(code) }), 'sound');

  async function toggleShare() {
    // Nobody shares a screen in the visitor office: its TV shows nothing a visitor picked.
    if (visiting()) return;
    if (voice.sharing) voice.stopShare();
    else {
      // Never nothing: the TV says what's happening until the screen is up on it, or why it isn't.
      const denied = () => deps.tv.notice(tr('Screen recording permission needed'));
      if (!(await screenPermission())) return denied();
      deps.tv.notice(tr('Choosing a screen'), 0);
      const failure = await voice.startShare();
      if (voice.sharing) return deps.tv.notice(null);
      if (!(await screenPermission())) return denied();
      if (!failure) return deps.tv.notice(null);
      deps.tv.notice(failure.text);
      if (!failure.quiet) toast(failure.text, 'warn');
    }
  }

  function currentShares(): [string, MediaStream][] {
    const out: [string, MediaStream][] = [];
    const local = voice.localScreen;
    if (local) out.push([tr("You"), local]);
    for (const [id, s] of voice.remoteScreens()) {
      const peer = store.peers.get(id);
      // A screen shared on another floor is on that floor's TV.
      if (peer && !store.onMyFloor(peer)) continue;
      out.push([peer?.name ?? tr("Someone"), s]);
    }
    return out;
  }

  function refreshShares() {
    const shares = currentShares();
    // Remote shares win the TV; your own share is what others see anyway.
    const pick = shares.find(([who]) => who !== tr('You')) ?? shares[0];
    const stream = pick?.[1] ?? null;
    deps.tv.show(stream);
    const box = $('shares');
    box.replaceChildren(
      ...shares
        .filter(([who]) => who !== tr('You'))
        .map(([who, s]) => {
          const v = h('video', { autoplay: true, playsinline: true, muted: true }) as HTMLVideoElement;
          v.srcObject = s;
          return h('div.share-thumb', { onclick: () => watchShare(), title: tr("Watch full screen") }, v, h('span.who', {}, `🖥️ ${who}`));
        }),
    );
    ctx.hint.invalidate();
  }

  /** Someone's shared screen, full screen: someone else's before your own. With nobody sharing, you share yours. */
  function watchShare() {
    const streams = currentShares();
    if (!streams.length) {
      void toggleShare();
      return;
    }
    const video = h('video', { autoplay: true, playsinline: true, muted: true }) as HTMLVideoElement;
    // What's on the TV: someone else's screen before your own.
    const [who, stream] = streams.find(([name]) => name !== tr('You')) ?? streams[0];
    video.srcObject = stream;
    const close = h('button.btn.close', { 'aria-label': tr("Close") }, '✕');
    const el = h('div.modal.viewer', { role: 'dialog', 'aria-label': tr("Screen share") }, h('header', {}, h('h2', {}, trf("🖥️ {0}'s screen", who)), close), video);
    const modal = openModal(el, { doing: trf("🖥️ watching {0}'s screen", who), onClose: () => (video.srcObject = null) });
    close.addEventListener('click', () => modal.close());
  }

  voice.onChange(() => {
    ctx.hud.refresh();
    refreshShares();
  });
  // Said once a session per person: retrying (restartIce) fails the same way on the same networks.
  const unreachable = new Set<string>();
  voice.onFailed((id) => {
    if (unreachable.has(id)) return;
    unreachable.add(id);
    const who = store.peers.get(id)?.name ?? 'someone';
    toast(trf("🎙️ Can't connect voice with {0}", who), 'warn');
  });
  ctx.messages.on('peer.join', () => voice.syncPeers());
  ctx.messages.on('peer.leave', () => voice.syncPeers());
  ctx.messages.on('rtc', (msg) => void voice.handleSignal(msg.from, msg.data as never));

  return { toggleVoice, toggleShare, currentShares, refreshShares, watchShare };
}

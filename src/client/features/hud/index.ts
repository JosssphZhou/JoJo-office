import { tr, trf } from '../../i18n';
/**
 * The HUD: a few buttons on the top bar, everything else in the ☰ menu (Tab), with H for the controls
 * and F to hang a picture; the project in the corner (click it for the floors); Settings, and your
 * character.
 */
import { ROOF } from '../../../shared/rooftop';
import type { Ctx } from '../../core/context';
import type { CoreState } from '../../core/ctx';
import { builtFloors } from '../../core/floors';
import type { Parts } from '../../core/parts';
import { waitingInOrder, waitingText } from '../../nextup';
import { saveSettings, store } from '../../state';
import { observing } from '../../shared/hiring';
import { visiting } from '../../shared/visitor';
import { openAccounts } from '../../ui/accounts';
import { openBoard } from '../../ui/boards';
import { openCharacter } from '../../ui/character';
import { $ } from '../../ui/dom';
import { toggleFloorMenu } from '../../ui/floormenu';
import { GARAGE } from '../../ui/elevator';
import { openHelp } from '../../ui/hud';
import { keyName } from '../../ui/keyname';
import { mountHud } from '../../ui/menu';
import { watchHudEmoji } from '../../ui/overlay';
import { openServices } from '../../ui/services';
import { openSettings, type SettingsPane } from '../../ui/settings';
import { needsSigningIn, openSignIns } from '../../ui/signins';
import { openTeam } from '../../ui/team';
import { openUpgrade } from '../../ui/upgrade';
import { openWhiteboard } from '../whiteboard/ui';
import { exitFullscreenAction } from '../../ui/exit-fullscreen';
import { describeSky } from '../../world/sky';

export type HudParts = Pick<Parts, 'worlds' | 'place' | 'travel' | 'you' | 'actions' | 'waiting' | 'meeting' | 'bookshelf' | 'hanging' | 'talk' | 'notifier'>;

/** Listens for clicks on the HUD and the project, registers what the HUD follows (see mountHud), and binds Tab, H and F. */
export function installHud(ctx: Ctx, core: CoreState, parts: HudParts) {
  const { net, voice, settings, player, sound } = ctx;
  const { inOffice } = parts.worlds;
  const { travel, waiting, actions, hanging, talk } = parts;

  watchHudEmoji();
  // Buttons must not keep focus, or Space (jump) would click them again.
  $('hud').addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button');
    if (btn) setTimeout(() => btn.blur(), 0);
  });
  // The project in the corner is the floor you're on; click it for the list of floors to go to.
  $('project').addEventListener('click', () => {
    if (!store.floor) return travel.showElevator();
    toggleFloorMenu($('project'), { go: id => parts.place.downstairs() ? travel.ride(id) : travel.switchFloor(id), elevator: travel.showElevator, roof: inOffice() ? () => travel.ride(ROOF) : null, garage: inOffice() ? () => travel.ride(GARAGE) : null, downstairs: parts.place.downstairs });
  });

  // ---- The HUD: a few buttons on the top bar, everything else in the ☰ menu ----------------------------
  /** The office only views herdr: starting employees, GitHub, accounts and upgrades are off (see shared/observer.ts). */
  const notObserving = () => !observing();
  /** A visitor has no board of servers, no drawing board, no search, no screen to share, no picture to hang and no 2D view (see shared/visitor.ts). */
  const notVisiting = () => !visiting();
  const waitingNow = () => waitingInOrder(store.workers.values());
  const noMedia = () => (window.isSecureContext ? undefined : tr("Voice and screen sharing need HTTPS or localhost"));
  const hud = mountHud(
    [
      { id: 'issues', icon: 'pin', label: tr("Issues"), section: 'Open', shown: notObserving, count: () => store.issues.items.filter((i) => i.state === 'OPEN').length, run: () => openBoard('issues', net, actions.boardActions()) },
      { id: 'pulls', icon: 'git-pull-request', label: tr("Pull requests"), section: 'Open', shown: notObserving, count: () => store.pulls.items.filter((p) => p.state === 'OPEN').length, run: () => openBoard('pulls', net, actions.boardActions()) },
      { id: 'queue', icon: 'clipboard-list', label: tr("Task queue"), section: 'Open', shown: notObserving, count: () => store.queue.tasks.filter((t) => t.status !== 'done').length, run: waiting.showQueue },
      { id: 'services', icon: 'globe', label: tr("Services"), section: 'Open', shown: notVisiting, count: () => store.services.items.length, run: () => openServices() },
      { id: 'whiteboard', icon: 'square-pen', label: tr("Whiteboard"), section: 'Open', shown: notVisiting, run: () => openWhiteboard(net) },
      // Up on the top bar while a meeting is on: what's being worked through in the meeting room.
      {
        id: 'meeting',
        icon: 'handshake',
        label: tr("Meeting room"),
        section: 'Open',
        shown: notObserving,
        status: () => store.meeting.current?.status === 'running',
        chip: () => tr("In a meeting"),
        run: () => parts.meeting.showMeeting(),
      },
      { id: 'search', icon: 'search', label: tr("Search"), section: 'Open', key: '/', shown: notVisiting, run: waiting.showSearch },
      // The office has its bookshelf for them; a map of its own may not.
      { id: 'docs', icon: 'library', label: tr("Docs"), section: 'Open', shown: () => !inOffice() && !visiting(), run: parts.bookshelf.showBookshelf },
      { id: 'elevator', icon: 'arrow-up-down', label: () => (inOffice() ? tr("Elevator") : tr("Floors")), section: 'Open', count: () => store.floors.reduce((n, f) => n + (f.id === store.floor ? 0 : f.waiting), 0), run: travel.showElevator },
      { id: 'roof', icon: 'martini', label: tr("Rooftop bar"), section: 'Open', shown: () => !core.upTop && inOffice() && builtFloors().length > 0, run: () => travel.ride(ROOF) },
      { id: 'garage', icon: 'car', label: tr("Garage"), section: 'Open', shown: () => inOffice() && !parts.place.downstairs() && builtFloors().length > 0, run: () => travel.ride(GARAGE) },
      // In voice, V is push to talk, so leaving is only from here.
      { id: 'voice', icon: 'mic', label: () => (voice.inVoice ? tr("Leave voice") : tr("Join voice")), section: 'Together', key: () => (voice.inVoice ? undefined : keyName(settings.talkKey)), on: () => voice.inVoice, blocked: noMedia, run: () => void talk.toggleVoice() },
      // While you're in voice, the top bar keeps the mute button handy: one click and nothing is sent, whatever key is held.
      {
        id: 'mute',
        icon: () => (voice.micOff ? 'mic-off' : 'mic'),
        label: () => (voice.micOff ? tr("Unmute") : tr("Mute")),
        section: 'Together',
        key: 'M',
        shown: () => voice.inVoice,
        status: () => voice.inVoice,
        on: () => voice.inVoice,
        tone: () => (voice.micOff ? 'danger' : undefined),
        run: () => voice.toggleMute(),
      },
      { id: 'share', icon: 'monitor', label: () => (voice.sharing ? tr("Stop sharing") : tr("Share screen")), section: 'Together', shown: notVisiting, on: () => voice.sharing, status: () => voice.sharing, chip: () => tr("Sharing"), blocked: noMedia, run: () => void talk.toggleShare() },
      { id: 'decor', icon: 'image', label: () => (hanging.hanger.active ? tr("Stop hanging the picture") : tr("Hang a picture")), section: 'Together', key: 'F', shown: () => inOffice() && notObserving() && !visiting(), on: () => hanging.hanger.active, status: () => hanging.hanger.active, run: () => (hanging.hanger.active ? hanging.hanger.cancel() : hanging.startHanging()) },
      { id: 'team', icon: 'users', label: tr("Invite teammates"), section: 'Together', shown: () => store.invites && !observing(), run: () => openTeam(net) },
      { id: 'accounts', icon: 'key-round', label: tr("Accounts"), section: 'Together', shown: () => store.me.admin && !observing(), run: () => openAccounts(net) },
      { id: 'signins', icon: 'lock', label: tr("Your sign-ins"), section: 'Together', shown: () => !!store.me.account && !observing(), tone: () => (needsSigningIn() ? 'danger' : undefined), status: needsSigningIn, chip: () => tr("Sign in to Claude"), run: () => openSignIns(net) },
      { id: 'settings', icon: 'settings', label: tr("Settings"), section: 'Office', run: showSettings },
      { id: 'help', icon: 'help', label: tr("Controls"), section: 'Office', key: 'H', run: openHelp },
      exitFullscreenAction(),
      { id: 'lite', icon: 'smartphone', label: tr("2D view"), section: 'Office', shown: notVisiting, run: () => location.assign('/lite') },
      {
        id: 'upgrade',
        icon: 'arrow-up',
        label: () => (store.upgrade.phase === 'building' ? tr("Upgrading…") : store.upgrade.latest ? tr("Update the office") : tr("Upgrade the office")),
        section: 'Office',
        shown: () => store.upgrade.available && !observing(),
        // A new version, or one being built, gets a place on the top bar until it's in.
        status: () => !!store.upgrade.latest || store.upgrade.phase === 'building',
        chip: () => (store.upgrade.phase === 'building' ? tr("Upgrading…") : tr("Update")),
        tone: () => (store.upgrade.latest && store.upgrade.phase !== 'building' ? 'primary' : undefined),
        title: () => (store.upgrade.latest ? trf("New version: {0}", store.upgrade.latest.subject) : tr("Upgrade the office")),
        run: () => openUpgrade(net),
      },
      // Up on the top bar while workers wait on someone (N does the same), next to the Workers button.
      {
        id: 'waiting',
        icon: () => (waitingNow().some((w) => w.status === 'needs_input') ? 'hand' : 'circle-check'),
        label: tr("Next worker that needs you"),
        section: 'Open',
        key: 'N',
        shown: () => waitingNow().length > 0,
        status: () => waitingNow().length > 0,
        chip: () => waitingText(waitingNow()),
        on: () => waitingNow().every((w) => w.status === 'done'),
        tone: () => (waitingNow().some((w) => w.status === 'needs_input') ? 'danger' : undefined),
        run: waiting.goToNextWaiting,
      },
    ],
    settings,
    () => saveSettings(settings),
  );
  ctx.keys.bind({
    code: 'Tab',
    preventDefault: true,
    run: () => {
      hud.toggleMenu();
    },
  });
  ctx.keys.bind({
    code: 'KeyH',
    run: () => {
      openHelp();
    },
  });
  ctx.keys.bind({
    code: 'KeyF',
    when: notVisiting,
    run: () => {
      // A picture is fetched through /api/image, which the herdr observer refuses.
      if (observing()) return;
      hanging.startHanging();
    },
  });
  function showSettings(pane?: SettingsPane) {
    openSettings(
      net,
      settings,
      (s) => {
        Object.assign(settings, s);
        saveSettings(settings);
        // How you talk may have changed: the talk key or an open mic, which microphone, its gate.
        voice.configure({ pushToTalk: settings.pushToTalk, device: settings.micDevice, gate: settings.micGate });
        hud.refresh();
        player.setView(settings.view);
        sound.setVolume(settings.volume, settings.muted);
        sound.setMusicVolume(settings.music, settings.musicMuted);
      },
      editProfile,
      sound,
      parts.notifier,
      signOut,
      store.sky ? { now: describeSky(store.sky, store.officeNow()), live: !!store.sky.city } : undefined,
      pane,
    );
  }

  async function signOut() {
    await fetch('/api/logout', { method: 'POST' }).catch(() => {});
    location.href = '/login';
  }

  function editProfile() {
    openCharacter(false, (p) => {
      parts.you.showMyProfile(p);
      net.send({ t: 'profile', name: p.name, color: p.color, look: p.look });
    });
  }

  return { hud, showSettings, editProfile };
}

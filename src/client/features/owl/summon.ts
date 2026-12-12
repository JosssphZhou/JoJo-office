// Calling the owl over: the call key (Z until you pick another in Settings) has your character put an
// arm up and whistle, and the owl flies to you and keeps you company on the wing, a little behind you and
// off to your left (call.ts has the flight, follow.ts the spot it keeps to). E then opens the main
// conversation's card, as at its perch. The call key again, with the owl by you and no reply in its beak,
// sends it home: it hoots and flies back to its perch. A teammate's call is passed on to everyone
// on their floor, so the owl flies to whoever called it on every page. A visitor has no call key.
import './ui.css';
import * as THREE from 'three';
import type { Ctx } from '../../core/context';
import { features } from '../../core/features';
import type { Parts } from '../../core/parts';
import type { Off } from '../../core/registry';
import { tr, trf } from '../../i18n';
import { visiting } from '../../shared/visitor';
import { DEFAULT_OWL_KEY, store } from '../../state';
import { h } from '../../ui/dom';
import { keyName } from '../../ui/keyname';
import { registerPersonalSetting, type PersonalSetting, type SettingsApi } from '../../ui/settings-sections';
import type { Person } from '../../world/character';
import type { Interactable } from '../../world/types';
import { OwlCall, type CallPose, type Where } from './call';
import { Follow } from './follow';

/** What the owl is called where it says its name: the office's name for it (AGENT_OFFICE_OWL_NAME), else the page's word. */
export const owlName = (): string => features.owlName || tr('Owl');

/** How long the caller's arm is up (s). */
const GESTURE = 0.9;
/** Keys that are never the call key: walking, running and jumping, the emotes, and the ones windows and menus take. */
const RESERVED = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight', 'Escape', 'Enter', 'Tab', 'MetaLeft', 'MetaRight', 'KeyM', 'KeyG', ...[1, 2, 3, 4, 5, 6].flatMap((n) => [`Digit${n}`, `Numpad${n}`])]);

export interface SummonHooks {
  /** Whether there's an owl here to call: in the office, with a main conversation. */
  here(): boolean;
  /** E at the owl by you: what E at its perch does. */
  press(): void;
  /** The call key with the owl by you: whether it opened the reply it brought (else the key sends it home). */
  read(): boolean;
  /** It hoots, sent home. */
  hoot(): void;
}

export interface OwlSummon {
  readonly call: OwlCall;
  /** Each frame, for the owl itself: where the call puts it, or null when index.ts draws it as usual (at home, or on an errand). */
  step(now: number, owl: Where, home: Where): CallPose | null;
  /** How visible the owl flying by its caller is now, from how visible it was (see followFade): 1 when the call doesn't have it there. */
  fade(was: number, dt: number, owl: THREE.Vector3): number;
  /** Sends the owl to you with a new reply, nobody whistling for it (news.ts). */
  bring(): void;
  /** Sends it home from you, on everyone's page: the call key again, or the reply it brought read. */
  home(): void;
  /** Whether nothing else you could use is in reach where you stand: then E is the owl's, flying by you. */
  nothingElseNear(mine: Interactable): boolean;
}

export function summonOwl(ctx: Ctx, parts: Pick<Parts, 'peers' | 'pointer' | 'worlds'>, hooks: SummonHooks): OwlSummon {
  const call = new OwlCall();
  const sec = () => performance.now() / 1000;
  /** Whose arm is up, until when (s): '' is you. */
  const gestures = new Map<string, number>();

  const personOf = (who: string): Person | undefined => (who ? parts.peers.remotes.get(who)?.person : ctx.me);
  const follow = new Follow(() => ctx.player.colliders);
  /** The spot the owl keeps to by `who`: on their left (the arm they whistle with is the right) while there's room, facing their way. */
  function spot(who: string): Where | null {
    const p = personOf(who);
    return p ? follow.spot(p.root.position, p.root.rotation.y, p.root.scale.y) : null;
  }
  /** Holds the owl on `who`'s side of any wall. */
  function clear(who: string, at: THREE.Vector3): boolean {
    const p = personOf(who);
    return !!p && follow.clear(at, p.root.position, p.root.scale.y);
  }
  const look = new THREE.Vector3();
  /** Their arm goes up and they whistle, from where they stand. */
  function whistle(who: string) {
    const p = personOf(who);
    if (!p) return;
    gestures.set(who, sec() + GESTURE);
    const at = p.root.position;
    ctx.sound.owlWhistle({ x: at.x, y: at.y + 1.5, z: at.z });
  }

  function summon() {
    call.call('', sec());
    whistle('');
    if (ctx.player.view === 'first') ctx.hands.emote('wave');
    ctx.net.send({ t: 'owl.call' });
  }
  /** Sends it home from you, on everyone's page. */
  function home() {
    if (call.who !== '' || (call.phase !== 'coming' && call.phase !== 'beside')) return;
    call.home();
    ctx.net.send({ t: 'owl.call', home: true });
  }
  ctx.messages.on('peer.owlcall', (m) => {
    if (m.home) {
      // Whoever it flies by sent it home.
      if (call.who === m.id && (call.phase === 'coming' || call.phase === 'beside')) {
        if (call.phase === 'beside') hooks.hoot();
        call.home();
      }
      return;
    }
    if (!hooks.here() || !personOf(m.id)) return;
    call.call(m.id, sec());
    if (!m.news) whistle(m.id);
  });

  // The caller's arm up over their head, with a little wave of the hand: after their own pose this frame (the
  // people's ticks, and yours in 'me', run before this).
  ctx.ticks.add('others', () => {
    if (!gestures.size) return;
    const now = sec();
    for (const [who, until] of gestures) {
      const p = personOf(who);
      const left = until - now;
      if (!p || left <= 0) {
        gestures.delete(who);
        continue;
      }
      const u = GESTURE - left;
      const k = Math.min(1, u / 0.15, left / 0.25);
      const arm = p.rig.armL;
      arm.rotation.x = THREE.MathUtils.lerp(arm.rotation.x, -0.2, k);
      arm.rotation.z = THREE.MathUtils.lerp(arm.rotation.z, -2.75 + Math.sin(u * 14) * 0.1, k);
    }
  });

  if (!visiting()) {
    let off: Off | null = null;
    const bind = (code: string) => {
      off?.();
      // A visitor let in on the LAN (visitor-rules) has no call either; the server drops theirs too.
      off = ctx.keys.bind({
        code,
        repeat: false,
        when: () => hooks.here() && store.me.visitor !== true,
        // By you: the reply it brought, if any, else home it goes. Anywhere else, it's called over.
        run: () => {
          if (call.phase !== 'beside' || call.who !== '') return summon();
          if (hooks.read()) return;
          hooks.hoot();
          home();
        },
      });
    };
    bind(ctx.settings.owlKey);
    registerPersonalSetting((api) => keySetting(ctx, api, bind));
    // In first person the owl by you is out of sight: E with nothing else to use is for it.
    ctx.keys.add('emote', (e) => {
      if (e.code !== 'KeyE' || e.repeat || call.phase !== 'beside' || call.who !== '' || parts.pointer.target()) return false;
      hooks.press();
      return true;
    });
  }

  return {
    call,
    step: (now, owl, home) => call.step(now, { owl, home, target: call.phase === 'idle' || !hooks.here() ? null : spot(call.who), wing: parts.worlds.officeShape(), clear: (at) => clear(call.who, at) }),
    bring() {
      call.call('', sec());
      ctx.net.send({ t: 'owl.call', news: true });
    },
    home,
    fade(was, dt, owl) {
      const p = call.phase === 'beside' ? personOf(call.who) : undefined;
      if (!p) return 1;
      // You called it and look out from your own eyes: it keeps out of the way of what you look at.
      const eye = call.who === '' && ctx.player.view === 'first' ? { at: ctx.camera.position, look: ctx.camera.getWorldDirection(look) } : undefined;
      return follow.fade(was, dt, owl, p.root.position, p.root.scale.y, eye);
    },
    nothingElseNear(mine) {
      const me = ctx.player.pos;
      for (const list of [ctx.office.interactables, ...ctx.usables.lists()]) {
        for (const it of list) {
          if (it === mine || it.off || Math.abs((it.y ?? 0) - me.y) > 1.5) continue;
          if (Math.hypot(it.x - me.x, it.z - me.z) < it.radius) return false;
        }
      }
      return true;
    },
  };
}

/** Settings → You: the call key, and back to Z. The next key pressed after a click on it becomes the call key; Esc keeps the one there was. */
function keySetting(ctx: Ctx, api: SettingsApi, bind: (code: string) => void): PersonalSetting {
  let capturing = false;
  const button = h('button.ui-btn.owl-key', { type: 'button' });
  const reset = h('button.ui-btn.ghost', { type: 'button' }, tr('Back to Z'));
  const note = h('p.ui-note.bad', { hidden: true });
  const paint = () => {
    button.textContent = capturing ? tr('Press a key') : keyName(api.get().owlKey);
    button.classList.toggle('on', capturing);
    reset.classList.toggle('ui-hidden', api.get().owlKey === DEFAULT_OWL_KEY);
    if (!capturing) note.hidden = true;
  };
  const taken = (code: string) => RESERVED.has(code) || code === api.get().talkKey || (code !== api.get().owlKey && ctx.keys.claims(code));
  const set = (code: string) => {
    api.change({ owlKey: code });
    bind(code);
  };
  const onKey = (e: KeyboardEvent) => {
    // The window closed while it waited: the key is the office's again.
    if (!button.isConnected) return stop();
    e.preventDefault();
    e.stopPropagation();
    if (e.code === 'Escape') return stop();
    if (taken(e.code)) {
      note.textContent = trf('{0} is already taken', keyName(e.code));
      note.hidden = false;
      return;
    }
    set(e.code);
    stop();
  };
  function stop() {
    capturing = false;
    window.removeEventListener('keydown', onKey, true);
    paint();
  }
  button.addEventListener('click', () => {
    if (capturing) return stop();
    capturing = true;
    window.addEventListener('keydown', onKey, true);
    paint();
  });
  reset.addEventListener('click', () => {
    set(DEFAULT_OWL_KEY);
    paint();
  });
  paint();
  return { title: trf('Call {0}', owlName()), body: [h('div.ui-field-row', {}, button, reset), note] };
}

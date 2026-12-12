import type { Ctx } from '../../core/context';
import type { Parts } from '../../core/parts';
import { tr } from '../../i18n';
import { h } from '../../ui/dom';
import { icon } from '../../ui/kit';
import { discoverRoom, roomApi, roomMode, type RoomSession, type RoomMember } from './api';
import { roomPrivacy } from './privacy';
import { roomPanel } from './panel';
import './ui.css';

/** Private-room identity is independent of the local office's administrator account. */
export function installRoom(ctx: Ctx, parts: Pick<Parts, 'focus'>) {
  if (!roomMode()) {
    const discover = async () => {
      const session = await discoverRoom();
      if (session?.bridge && session.member) { clearInterval(timer); mountRoom(ctx, parts, session); }
    };
    const timer = setInterval(() => void discover(), 15000);
    void discover();
    return;
  }
  mountRoom(ctx, parts);
}

function mountRoom(ctx: Ctx, parts: Pick<Parts, 'focus'>, initial?: RoomSession) {
  const bridge = initial?.bridge === true;
  const sceneVersion = (window as unknown as Record<string, unknown>).__OFFICE_ROOM_SCENE__ ?? '';
  let rebuilding = false;
  const privacy = bridge ? null : roomPrivacy(ctx);
  document.body.classList.add('room-active');
  const status = h('span.ui-tag', { role: 'status' }, tr('Work offline'));
  let session: RoomSession | null = initial ?? null;
  let panel: ReturnType<typeof roomPanel> | null = null;
  const pending = h('span.ui-tag.warn', { hidden: true });
  const button = h('button.ui-btn', { type: 'button', 'aria-label': tr('Room members'), onclick: () => {
    if (session) panel = roomPanel(session, () => { panel = null; parts.focus.backToGame(); });
  } }, icon('users'), tr('Room members'), pending);
  document.getElementById('hud')!.append(h('div.room-tools', {}, status, button));
  let polling = false;
  const refresh = async () => {
    if (polling || document.hidden) return;
    polling = true;
    try {
      session = await roomApi<RoomSession>('session');
      if (!session.member) {
        if (!bridge) location.replace('/room.html');
        return;
      }
      if (!bridge && session.sceneVersion !== undefined && session.sceneVersion !== sceneVersion && !rebuilding) {
        rebuilding = true;
        location.reload();
        return;
      }
      privacy?.session(session);
      status.textContent = tr(bridge ? (session.publisherOnline ? 'Room connected' : 'Room offline') : (session.publisherOnline ? 'Work live' : 'Work offline'));
      status.classList.toggle('ok', session.publisherOnline);
      panel?.refresh(session);
      if (session.member.role === 'owner' && !session.bindingRequired && (!bridge || session.publisherOnline)) {
        const result = await roomApi<{ members: RoomMember[] }>('members');
        const count = result.members.filter(member => member.requested).length;
        pending.hidden = count === 0;
        pending.textContent = String(count);
      } else pending.hidden = true;
    } catch { privacy?.failed(); status.textContent = tr(bridge ? 'Room offline' : 'Reconnecting…'); }
    finally { polling = false; }
  };
  void refresh();
  setInterval(() => void refresh(), 3000);
  document.addEventListener('visibilitychange', () => void refresh());
}

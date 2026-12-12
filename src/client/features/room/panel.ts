import { store } from '../../state';
import { tr } from '../../i18n';
import { h, openModal, toast, type Modal } from '../../ui/dom';
import { icon } from '../../ui/kit';
import { roomApi, roomPublicOrigin, roleName, type RoomMember, type RoomRole, type RoomSession } from './api';

const badge = (text: string, on = false) => h('span.ui-tag', { class: on ? 'ok' : '' }, tr(text));
export function roomPanel(initial: RoomSession, backToGame: () => void): { refresh(session: RoomSession): void } {
  let session = initial;
  let closed = false;
  let busy = false;
  let membersKey = '';
  let sessionKey = '';
  const status = h('div.room-status');
  const mine = h('div.room-actions');
  const members = h('div.room-members');
  const loginLink = h('div.room-invite');
  const management = h('div.room-invite');
  const error = h('p.ui-note.bad', { role: 'alert' });
  const body = h('div.ui-body', {}, status, mine, error);
  const window = h('section.ui-window.private-room-window', {}, h('header.ui-titlebar', {}, icon('users'), h('h2', {}, tr('Room members'))), body);
  const modal: Modal = openModal(window, { acrossFloors: true, onClose: () => { closed = true; backToGame(); } });

  async function action(path: string, data: unknown, method?: string) {
    if (busy) return;
    busy = true;
    error.textContent = '';
    try {
      await roomApi(path, data, method);
      membersKey = '';
      refresh(await roomApi<RoomSession>('session'));
    } catch (cause) { error.textContent = tr(cause instanceof Error ? cause.message : 'Room unavailable'); }
    finally { busy = false; }
  }
  function renderMember(member: RoomMember) {
    const login = h('button.ui-btn.sm', { type: 'button' }, tr('Login link'));
    login.addEventListener('click', async () => {
      login.disabled = true;
      try {
        const result = await roomApi<{ token: string; publicOrigin?: string }>('invites', { memberId: member.id });
        const url = new URL('/room.html', roomPublicOrigin(session, result));
        url.hash = new URLSearchParams({ invite: result.token }).toString();
        const link = h('input.ui-input.room-invite-link', { readonly: true, 'aria-label': tr('Login link') });
        link.value = url.href;
        link.addEventListener('focus', () => link.select());
        const copy = h('button.ui-btn', { type: 'button', onclick: () => void navigator.clipboard.writeText(link.value).then(() => toast(tr('Copied'))).catch(() => { link.focus(); link.select(); }) }, tr('Copy'));
        loginLink.replaceChildren(h('span.ui-label', {}, member.name), link, copy);
        loginLink.scrollIntoView({ block: 'nearest' });
      } catch { error.textContent = tr('Room unavailable'); }
      finally { login.disabled = false; }
    });
    const actions = h('div.room-actions', {}, login);
    if (member.role !== 'owner') {
      const role = h('select.ui-input', { 'aria-label': `${member.name} ${tr('Role')}` });
      for (const value of ['visitor', 'friend', 'cofounder'] as const) role.append(h('option', { value }, tr(roleName[value])));
      role.value = member.role;
      role.addEventListener('change', () => { role.blur(); void action('members', { memberId: member.id, role: role.value }); });
      actions.append(role);
      if (member.role !== 'cofounder') actions.append(h('button.ui-btn.sm', { type: 'button', disabled: !member.online && !member.canReadWork, onclick: () => void action('grants', { memberId: member.id, allow: !member.canReadWork }) }, tr(member.canReadWork ? 'Revoke access' : 'Allow viewing')));
      const remove = h('button.ui-btn.danger.sm', { type: 'button' }, tr('Remove member'));
      remove.addEventListener('click', () => {
        const confirm = h('section.ui-window.private-room-window', {}, h('header.ui-titlebar', {}, h('h2', {}, tr('Remove member'))),
          h('div.ui-body', {}, h('p.room-member-name', {}, member.name)));
        const dialog = openModal(confirm);
        confirm.append(h('footer.ui-footer', {}, h('button.ui-btn', { type: 'button', onclick: () => dialog.close() }, tr('Cancel')),
          h('button.ui-btn.danger.solid', { type: 'button', onclick: () => { dialog.close(); void action('members', { memberId: member.id }, 'DELETE'); } }, tr('Remove member'))));
      });
      actions.append(remove);
    }
    return h('div.ui-card.room-member', {},
      h('div', {}, h('div.room-member-name', {}, member.name), h('div.room-member-status', {}, badge(roleName[member.role]), badge(member.online ? 'Member online' : 'Member offline', member.online), member.requested && badge('Awaiting approval'), member.canReadWork && badge('Read only', true))), actions);
  }
  function inviteSection() {
    const choice = h('select.ui-input', { 'aria-label': tr('Invitation role') });
    for (const role of ['friend', 'visitor', 'cofounder'] as RoomRole[]) choice.append(h('option', { value: role }, tr(roleName[role])));
    const output = h('div.room-invite');
    const create = h('button.ui-btn', { type: 'button' }, tr('Invite'));
    create.addEventListener('click', async () => {
      create.disabled = true;
      error.textContent = '';
      try {
        const result = await roomApi<{ token: string; expiresAt: number; role: RoomRole; publicOrigin?: string }>('invites', { role: choice.value });
        const url = new URL('/room.html', roomPublicOrigin(session, result));
        url.hash = new URLSearchParams({ invite: result.token }).toString();
        const link = h('input.ui-input.room-invite-link', { readonly: true, 'aria-label': tr('Invitation link') });
        link.value = url.href;
        link.addEventListener('focus', () => link.select());
        const copy = h('button.ui-btn', { type: 'button' }, icon('copy'), tr('Copy'));
        copy.addEventListener('click', async () => {
          try { await navigator.clipboard.writeText(link.value); toast(tr('Copied')); }
          catch { link.focus(); link.select(); }
        });
        output.replaceChildren(badge(roleName[result.role]), link, copy);
      } catch (cause) { error.textContent = tr(cause instanceof Error ? cause.message : 'Room unavailable'); }
      finally { create.disabled = false; }
    });
    return h('section.room-invite', {}, h('div.room-actions', {}, choice, create), output);
  }
  if (session.member?.role === 'owner') { management.append(inviteSection(), loginLink, members); body.append(management); }
  if (!session.bridge) window.append(h('footer.ui-footer', {}, h('button.ui-btn.ghost', { type: 'button', onclick: () => void roomApi('logout', {}).then(() => { modal.close(); location.replace('/room.html'); }).catch(() => { error.textContent = tr('Room unavailable'); }) }, icon('log-out'), tr('Leave room'))));
  function refresh(next: RoomSession) {
    if (closed) return;
    session = next;
    const key = JSON.stringify([session.member?.role, session.publisherOnline, session.canReadWork, session.requested, session.bindingRequired, store.you]);
    if (key !== sessionKey) {
    sessionKey = key;
    management.hidden = !!session.bindingRequired || !!session.bridge && !session.publisherOnline;
    status.replaceChildren(badge(roleName[session.member?.role ?? 'visitor']), badge(session.bridge ? (session.publisherOnline ? 'Room connected' : 'Room offline') : (session.publisherOnline ? 'Work live' : 'Work offline'), session.publisherOnline), badge(session.canReadWork ? 'Read only' : 'Work locked', session.canReadWork));
    mine.replaceChildren();
    if (session.bridge && session.bindingRequired) mine.append(h('button.ui-btn.primary', { type: 'button', disabled: !store.you, onclick: () => void action('bind', { peerId: store.you }) }, tr('Connect this window')));
    if (!session.canReadWork) mine.append(h('button.ui-btn.primary', { type: 'button', disabled: session.requested, onclick: () => void action('request', {}) }, tr(session.requested ? 'Awaiting approval' : 'Request viewing')));
    }
    if (session.member?.role === 'owner' && !session.bindingRequired && (!session.bridge || session.publisherOnline)) void roomApi<{ members: RoomMember[] }>('members').then((result) => {
      if (closed) return;
      const key = JSON.stringify(result.members);
      // Leave focused controls in place when the next poll has no changes.
      if (key === membersKey || (document.activeElement?.tagName === 'SELECT' && members.contains(document.activeElement))) return;
      membersKey = key;
      members.replaceChildren(...result.members.map(renderMember));
    }).catch(() => { error.textContent = tr('Room unavailable'); });
  }
  refresh(session);
  return { refresh };
}

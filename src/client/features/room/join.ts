import '../../styles/palette.css';
import '../../ui/kit';
import { h } from '../../ui/dom';
import { icon } from '../../ui/kit';
import { tr } from '../../i18n';
import { roomApi, type RoomSession } from './api';
import './ui.css';

const params = new URLSearchParams(location.hash.slice(1));
const invite = params.get('invite') ?? '';
// Remove bearer credentials from browser history before rendering anything else.
history.replaceState(null, '', location.pathname);
document.documentElement.lang = /^zh/i.test(navigator.language) ? 'zh-CN' : 'en';
const name = h('input.ui-input', { name: 'name', autocomplete: 'nickname', maxlength: 24, required: true, 'aria-label': tr('Your name') });
const token = h('input.ui-input', { name: 'token', type: 'password', autocomplete: 'off', required: true, 'aria-label': tr('Invitation code') });
token.value = invite;
const error = h('p.ui-note.bad', { role: 'alert' });
const submit = h('button.ui-btn.primary', { type: 'submit' }, tr('Join room'));
const form = h('form.room-form', {},
  h('label.ui-label', {}, tr('Your name'), name),
  !invite && h('label.ui-label', {}, tr('Invitation code'), token), submit, error);
const card = h('section.ui-window.room-entry-card', {},
  h('header.ui-titlebar', {}, icon('house'), h('h2', {}, tr('Agent Office'))),
  h('div.ui-body', {}, h('p.ui-tag', {}, tr('Private room')), form));
document.getElementById('room-entry')!.append(card);
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!name.value.trim() || !token.value.trim()) return;
  submit.disabled = true;
  error.textContent = '';
  try {
    await roomApi<RoomSession>('join', { name: name.value.trim(), token: token.value.trim() });
    token.value = '';
    location.replace('/');
  } catch (cause) {
    error.textContent = tr(cause instanceof Error ? cause.message : 'Room unavailable');
    submit.disabled = false;
  }
});
// Opening an invitation in a browser already signed in must not silently consume it.
void roomApi<RoomSession>('session').then((session) => {
  if (session.member && !invite) location.replace('/');
  else if (session.member) {
    form.replaceChildren(h('p.ui-note', {}, session.member.name), h('button.ui-btn.primary', { type: 'button', onclick: () => location.replace('/') }, tr('Enter room')));
  } else name.focus();
}).catch(() => { error.textContent = tr('Room unavailable'); });

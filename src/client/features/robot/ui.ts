import '../slot/letter.css';
import './ui.css';
import { cleanRobotText, MAX_ROBOT_TEXT, ROBOT_PATH, type RobotReply, type RobotState } from '../../../shared/robot';
import { tr } from '../../i18n';
import { dictation } from '../../ui/dictate';
import { h, openModal, toast } from '../../ui/dom';

export function robotProblem(reply: RobotReply): string {
  const labels = {
    refused: 'Robot access refused', empty: 'Write something first', long: 'Robot message too long',
    offline: 'Robot is offline', unavailable: 'Robot service unavailable', failed: 'Robot request failed',
    busy: 'Robot is busy', expired: 'Robot reply expired',
  };
  return tr(labels[reply.error ?? 'failed']);
}

export async function robotPost(path: string, body: unknown, signal?: AbortSignal): Promise<RobotReply> {
  const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
  const reply = await res.json().catch(() => ({ ok: false, error: 'failed' })) as RobotReply;
  return res.ok ? reply : { ...reply, ok: false };
}

/** Same letter paper and hold-to-dictate controls as the mailbox, with its own destination. */
/** The details the head label leaves out: gateway, device and battery, each its own chip. */
function robotFacts(s: RobotState) {
  const on = (yes: boolean) => tr(yes ? 'Robot online' : 'Robot offline');
  return h('div.robot-facts', { role: 'status' },
    h('span', {}, `${tr('Gateway')} ${on(s.gateway)}`),
    h('span', {}, `${tr('Device')} ${on(s.gateway && s.device.connected)}`),
    ...(s.device.batteryPct === undefined ? [] : [h('span', {}, `${tr('Battery')} ${Math.round(s.device.batteryPct)}%`)]));
}

export function openRobotLetter(replied: (reply: RobotReply) => void, state: RobotState) {
  const area = h('textarea.slot-letter-text', { rows: 4, maxlength: String(MAX_ROBOT_TEXT * 2), placeholder: tr('Say something'), 'aria-label': tr('Message to Grok Bot') });
  const error = h('p.slot-letter-error', { role: 'alert' });
  const count = h('span.slot-letter-count');
  const send = h('button.slot-letter-send', { type: 'button' }, tr('Send'));
  let sending = false, closed = false;
  const abort = new AbortController();
  const paint = () => {
    const n = Array.from(cleanRobotText(area.value)).length;
    count.textContent = `${n} / ${MAX_ROBOT_TEXT}`;
    send.disabled = sending || n === 0 || n > MAX_ROBOT_TEXT;
    area.disabled = sending;
  };
  const said = dictation({ off: () => sending, insert(text) {
    const a = area.selectionStart, b = area.selectionEnd;
    area.value = area.value.slice(0,a) + text + area.value.slice(b);
    area.selectionStart = area.selectionEnd = a + text.length;
    paint();
  } });
  const el = h('div.slot-letter.robot-letter', { role: 'dialog', 'aria-label': 'Grok Bot' },
    h('header', {}, h('h2', {}, 'Grok Bot')),
    robotFacts(state),
    h('div.slot-letter-paper', {}, area, said.live), error,
    h('footer', {}, count, ...(said.button ? [said.button] : []), send));
  const modal = openModal(el, { doing: tr('Talking to robot'), onClose() { closed = true; said.drop(); abort.abort(); } });
  async function post() {
    const text = cleanRobotText(area.value);
    if (sending || !text || Array.from(text).length > MAX_ROBOT_TEXT) return;
    sending = true;
    said.drop();
    error.textContent = '';
    send.textContent = tr('Waiting for reply');
    paint();
    try {
      const reply = await robotPost(ROBOT_PATH.send, { text }, abort.signal);
      if (closed) return;
      if (reply.ok && typeof reply.text === 'string' && reply.replyId) { replied(reply); modal.close(); }
      else error.textContent = robotProblem(reply);
    } catch { if (!closed) error.textContent = tr('Robot request failed'); }
    finally { sending = false; send.textContent = tr('Send'); paint(); if (!closed) area.focus(); }
  }
  area.addEventListener('input', paint);
  area.addEventListener('keydown', e => {
    if (said.key(e)) return;
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); void post(); }
  });
  send.addEventListener('click', () => void post());
  paint();
  requestAnimationFrame(() => requestAnimationFrame(() => { if (!closed) area.focus(); }));
}

export function openRobotReply(text: string, say: () => void) {
  const el = h('div.slot-letter.robot-full', { role: 'dialog', 'aria-label': tr('Robot reply') },
    h('header', {}, h('h2', {}, 'Grok Bot')),
    h('div.robot-full-text', {}, text),
    h('footer', {}, h('button.slot-letter-send', { type: 'button', onclick: () => say() }, tr('Let robot read'))));
  openModal(el, { reading: true, doing: tr('Robot reply') });
}

export async function readRobotReply(replyId: string): Promise<void> {
  try {
    const reply = await robotPost(ROBOT_PATH.say, { replyId });
    toast(reply.ok ? tr('Robot is speaking') : robotProblem(reply), reply.ok ? 'info' : 'warn');
  } catch { toast(tr('Robot request failed'), 'warn'); }
}

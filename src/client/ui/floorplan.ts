import { tr, trf, placeLabel } from '../i18n';
import './floorplan.css';
import { LABEL_IDEAS, MAX_LABEL, SIGN_COLORS, cleanLabel, rowDesks, signColor, signInk } from '../../shared/floorplan';
import { DESK_BY_ID, WING } from '../../shared/layout';
import type { Net } from '../net';
import { store } from '../state';
import { h, openModal } from './dom';

const COLOR_KEY = 'agent-office.signColor';
function lastColor(): string {
  try {
    return signColor(localStorage.getItem(COLOR_KEY));
  } catch {
    return SIGN_COLORS[0].color;
  }
}

/** L at a desk: what the sign over it says (and its color), or take it down. */
export function openDeskLabel(net: Net, deskId: string) {
  const desk = DESK_BY_ID.get(deskId);
  if (!desk) return;
  const old = store.floorPlan.labels[deskId];
  let color = old?.color ?? lastColor();
  const input = h('input', { type: 'text', maxlength: MAX_LABEL, placeholder: tr("Operations"), 'aria-label': tr("Sign"), autocomplete: 'off', spellcheck: 'false' }) as HTMLInputElement;
  input.value = old?.text ?? '';
  const preview = h('div.sign-preview', { 'aria-hidden': 'true' });
  const swatches = h('div.swatches', { role: 'radiogroup', 'aria-label': tr("Color") });
  const ideas = h('div.label-ideas');
  const submit = h('button.btn.primary', { type: 'submit' }, old ? tr("Save") : tr("🪧 Hang it")) as HTMLButtonElement;
  const remove = old ? (h('button.btn.danger', { type: 'button' }, tr("Take it down")) as HTMLButtonElement) : null;
  const cancel = h('button.btn', { type: 'button' }, tr("Cancel"));
  const close = h('button.btn.close', { type: 'button', 'aria-label': tr("Close") }, '✕');
  const form = h(
    'form.modal.desklabel',
    { role: 'dialog', 'aria-label': trf("Sign over {0}", placeLabel(desk.label)) },
    h('header', {}, h('h2', {}, trf("🪧 Sign over {0}", placeLabel(desk.label))), close),
    h('div.body', {}, preview, h('label', { style: 'margin-top:14px' }, tr("What it says")), input, ideas, h('label', { style: 'margin-top:14px' }, tr("Color")), swatches),
    h('footer', {}, h('span.grow', {}, tr("It hangs from the ceiling over the desk, for everyone on this floor.")), remove, cancel, submit),
  ) as HTMLFormElement;
  form.noValidate = true;

  const render = () => {
    const text = cleanLabel(input.value);
    preview.style.background = color;
    preview.style.color = signInk(color);
    preview.textContent = text || tr("Operations");
    preview.classList.toggle('placeholder', !text);
    submit.disabled = !text && !old;
    submit.textContent = !text && old ? tr("Take it down") : old ? tr("Save") : tr("🪧 Hang it");
    for (const b of swatches.children) (b as HTMLElement).classList.toggle('sel', (b as HTMLElement).dataset.color === color);
  };
  swatches.replaceChildren(
    ...SIGN_COLORS.map((c) =>
      h('button.swatch', {
        type: 'button',
        role: 'radio',
        title: c.name,
        'aria-label': c.name,
        'data-color': c.color,
        style: `background:${c.color}`,
        onclick: () => {
          color = c.color;
          try {
            localStorage.setItem(COLOR_KEY, color);
          } catch {
            // private mode: the color just isn't remembered
          }
          render();
        },
      }),
    ),
  );
  ideas.replaceChildren(
    ...LABEL_IDEAS.map((idea) =>
      h(
        'button.btn',
        {
          type: 'button',
          onclick: () => {
            input.value = idea;
            render();
            input.focus();
          },
        },
        idea,
      ),
    ),
  );
  input.addEventListener('input', render);

  const modal = openModal(form, { doing: trf("🪧 labeling {0}", placeLabel(desk.label)) });
  const send = (text: string) => {
    net.send({ t: 'desk.label', deskId, text, color });
    modal.close();
  };
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = cleanLabel(input.value);
    if (text || old) send(text);
  });
  remove?.addEventListener('click', () => send(''));
  cancel.addEventListener('click', () => modal.close());
  close.addEventListener('click', () => modal.close());
  render();
  input.focus();
  input.select();
}

/** Expansion controls, opened with Shift+E (or E when full) at the back wall. */
export function openExpand(net: Net) {
  const close = h('button.btn.close', { type: 'button', 'aria-label': tr("Close") }, '✕');
  const status = h('div.expand-status');
  const expand = h('button.btn.primary', { type: 'button' }) as HTMLButtonElement;
  const shrink = h('button.btn', { type: 'button' }, tr('Shrink −2 desks')) as HTMLButtonElement;
  const el = h(
    'div.modal.expand',
    { role: 'dialog', 'aria-label': tr("Back office") },
    h('header', {}, h('h2', {}, tr('Back office')), close),
    h('div.body', {}, status),
    h('footer', {}, shrink, expand),
  );
  const names = (row: number) =>
    rowDesks(row)
      .map((d) => placeLabel(d.label))
      .join(tr(" and "));
  const render = () => {
    const level = store.floorPlan.wing;
    const full = level >= WING.rows;
    const last = level > 0 ? rowDesks(level) : [];
    const busy = last.find((d) => store.workerAtDesk(d.id));
    status.replaceChildren(
      h('p', {}, `${level}/${WING.rows}`),
      h('div.expand-rows', {}, ...Array.from({ length: WING.rows }, (_, i) => h('span', { class: i < level ? 'on' : '', title: names(i + 1) }, i < level ? '🪑🪑' : '\u2003\u2003'))),
      busy ? h('p.setting-note.bad', {}, `${placeLabel(busy.label)}\u2003${tr('Busy')}`) : '',
    );
    expand.disabled = full;
    expand.textContent = full ? tr('Full') : tr('Expand +2 desks');
    shrink.disabled = level === 0 || !!busy;
    shrink.style.display = level === 0 ? 'none' : '';
  };
  const off = [store.on('floorPlan', render), store.on('workers', render)];
  const modal = openModal(el, { doing: tr('Back office'), onClose: () => off.forEach((f) => f()) });
  expand.addEventListener('click', () => {
    net.send({ t: 'floor.expand' });
    modal.close();
  });
  shrink.addEventListener('click', () => {
    net.send({ t: 'floor.shrink' });
    modal.close();
  });
  close.addEventListener('click', () => modal.close());
  render();
}

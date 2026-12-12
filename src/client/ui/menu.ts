import { tr, trf } from '../i18n';
import './menu.css';
import { store, type HudPanel, type Settings, type Topic } from '../state';
import { visiting } from '../shared/visitor';
import { waitingOnSomeone } from '../notify';
import { DESK_BY_ID } from '../../shared/layout';
import { $, h, openModal, type Modal } from './dom';
import { icon, ICONS, type IconName } from './kit';
import { decorate, emojiIcon } from './kit/emoji';
import { peopleRows } from './people-rows';

/** One thing the ☰ menu does. Any of them can be pinned to the top bar. */
export interface HudAction {
  /** Pins are saved by it, so it never changes. */
  id: string;
  icon: IconName | (() => IconName);
  label: string | (() => string);
  section: 'Open' | 'Together' | 'Office';
  /** Its keyboard shortcut, if it has one (now). */
  key?: string | (() => string | undefined);
  /** A number worth knowing before you open it: open issues, tasks waiting… */
  count?: () => number;
  /** Pressed, like voice while you're in it. */
  on?: () => boolean;
  /** Stands out: an update to install, a muted mic. */
  tone?: () => 'primary' | 'danger' | undefined;
  /** Only offered some of the time (Invite, Accounts, Upgrade). */
  shown?: () => boolean;
  /** Up on the top bar by itself while true, pinned or not: you're sharing your screen, an update is out. */
  status?: () => boolean;
  /** Its words on the top bar while `status` put it there; a pinned one is just its icon. */
  chip?: () => string;
  /** Why it can't work here: it's greyed out and says so. */
  blocked?: () => string | undefined;
  title?: () => string;
  run: () => void;
}

const PANELS: { id: HudPanel; icon: IconName; label: string }[] = [
  { id: 'workers', icon: 'bot', label: tr("Workers") },
  { id: 'people', icon: 'users', label: tr("People") },
  { id: 'spend', icon: 'coins', label: tr("Spend") },
  { id: 'limits', icon: 'hourglass', label: tr("Claude limits") },
  { id: 'chat', icon: 'message-square', label: tr("Chat") },
  { id: 'floor', icon: 'building', label: tr("Floor details") },
];

/** The panels a visitor is offered (see shared/visitor.ts): there is no spend, no plan and no checkout to show them. */
const VISITOR_PANELS: ReadonlySet<HudPanel> = new Set(['workers', 'people', 'chat']);

/** The element each panel is. */
const PANEL_EL: Record<HudPanel, string> = { workers: 'workers-panel', people: 'people-panel', spend: 'spend', limits: 'limits', chat: 'chat', floor: 'project-meta' };

const ICON_NAMES = new Set<string>(ICONS.map((i) => i.name));

/** An action's icon on the top bar: an icon name as it is, an emoji as the kit's icon for it (kit/emoji.ts), or nothing when the kit has none. */
function dockIcon(raw: string): SVGSVGElement | null {
  const name = ICON_NAMES.has(raw) ? (raw as IconName) : emojiIcon(raw);
  return name ? icon(name, { size: 16 }) : null;
}

/** The ✕ in a panel's heading, which hides it until you turn it back on from the ☰ menu. */
export function panelHide(id: HudPanel): HTMLElement {
  return h('button.panel-x', { type: 'button', 'data-hud': id, 'aria-label': tr("Hide"), title: tr("Hide") }, icon('close', { size: 12 }));
}

export interface Hud {
  /** Redraws the top bar for a change the store doesn't announce (voice, hanging a picture). */
  refresh(): void;
  toggleMenu(): void;
}

/**
 * The HUD: the top bar's dock (what you pinned, what needs you now, the workers and the ☰ menu),
 * and the panels you choose to show. Everything else waits in the menu, so the office stays in view.
 */
export function mountHud(actions: HudAction[], settings: Settings, save: () => void): Hud {
  const dock = $('dock');
  const labelOf = (a: HudAction) => (typeof a.label === 'string' ? a.label : a.label());
  const iconOf = (a: HudAction) => (typeof a.icon === 'string' ? a.icon : a.icon());
  const keyOf = (a: HudAction) => (typeof a.key === 'function' ? a.key() : a.key);
  const classOf = (a: HudAction, blocked?: string) => [a.on?.() && 'on', a.tone?.(), blocked && 'dim'].filter(Boolean).join(' ');
  const offered = (a: HudAction) => a.shown?.() ?? true;
  const pinned = (a: HudAction) => settings.pins.includes(a.id);
  let menu: Modal | null = null;

  const menuBtn = h('button.dock-btn.dock-menu', { type: 'button', 'aria-label': tr("Menu"), 'aria-haspopup': 'menu', 'aria-expanded': 'false', title: tr("Menu: everything else, and what shows on screen (Tab)") }, icon('menu', { size: 18 }));
  menuBtn.addEventListener('click', () => toggleMenu());

  function applyPanels() {
    for (const p of PANELS) $(PANEL_EL[p.id]).classList.toggle('hud-off', !settings.hud[p.id]);
  }

  function setPanel(id: HudPanel, on: boolean) {
    settings.hud = { ...settings.hud, [id]: on };
    save();
    applyPanels();
    render();
  }

  function togglePin(a: HudAction) {
    settings.pins = pinned(a) ? settings.pins.filter((p) => p !== a.id) : [...settings.pins, a.id];
    save();
    render();
  }

  const badge = (n: number | undefined) => (n ? h('span.svc-count', {}, String(n)) : null);

  /** An action up on the top bar. */
  function dockButton(a: HudAction): HTMLElement {
    const chip = pinned(a) ? '' : a.chip?.();
    const blocked = a.blocked?.();
    const button = h(
      'button.dock-btn',
      {
        type: 'button',
        class: classOf(a, blocked),
        'data-action': a.id,
        'aria-label': labelOf(a),
        title: blocked ?? a.title?.() ?? `${labelOf(a)}${keyOf(a) ? ` (${keyOf(a)})` : ''}`,
        onclick: () => a.run(),
      },
      dockIcon(iconOf(a)),
      chip ? h('span.lbl', {}, chip) : null,
      badge(a.count?.()),
    );
    // A chip can still carry an emoji (the waiting count's); the bar is redrawn only when it reads differently, so it's drawn as icons here.
    decorate(button);
    return button;
  }

  /** Shows or hides a panel, with what it's about at a glance. */
  function panelChip(id: HudPanel, icon: string, label: string, n: number, title: string): HTMLElement {
    const on = settings.hud[id];
    return h(
      'button.dock-btn.dock-panel',
      { type: 'button', 'aria-pressed': String(on), title, onclick: () => setPanel(id, !settings.hud[id]) },
      dockIcon(icon),
      h('span.lbl', {}, label),
      n ? h('span.n', {}, String(n)) : null,
    );
  }

  function render() {
    const items: HTMLElement[] = actions.filter((a) => offered(a) && (pinned(a) || a.status?.())).map(dockButton);
    // People, not connections: the same person in two tabs is one (see people-rows.ts).
    const people = peopleRows(store.peers.values(), store.you).length;
    if (people > 1 || settings.hud.people) items.push(panelChip('people', 'users', tr("People"), people, trf("{0} in the office", people)));
    const workers = [...store.workers.values()];
    // Hired onto desks, bean bags and the meeting room's table; the board agents at their kiosks don't count.
    const hired = workers.filter((w) => !DESK_BY_ID.get(w.deskId)?.station).length;
    const waiting = workers.filter(waitingOnSomeone).length;
    const workersTitle = hired || waiting ? trf("{0} worker{1} on this floor{2}", hired, hired === 1 ? '' : 's', waiting ? trf(", {0} waiting on someone", waiting) : '') : tr("No workers on this floor yet");
    // Who's waiting has its own button on the bar (the 'waiting' action), so this just counts them.
    items.push(panelChip('workers', 'bot', tr("Workers"), hired, workersTitle));
    // Redrawn only when it looks different, so a busy worker's updates don't swap a button out from under a click.
    const next = h('div', {}, ...items);
    if (next.innerHTML !== [...dock.children].filter((c) => c !== menuBtn).map((c) => c.outerHTML).join('')) dock.replaceChildren(...items, menuBtn);
    else if (!menuBtn.isConnected) dock.append(menuBtn);
  }

  function toggleMenu() {
    if (menu) menu.close();
    else openMenu();
  }

  function openMenu() {
    const row = (a: HudAction) => {
      const blocked = a.blocked?.();
      const item = h(
        'button.menu-item.ui-row',
        {
          type: 'button',
          role: 'menuitem',
          class: classOf(a, blocked),
          title: blocked ?? a.title?.(),
          onclick: () => {
            menu?.close();
            a.run();
          },
        },
        h('span.mi-icon', {}, dockIcon(iconOf(a))),
        h('span.mi-label', {}, labelOf(a)),
        badge(a.count?.()),
        keyOf(a) ? h('kbd.mi-key.ui-kbd', {}, keyOf(a)!) : null,
      );
      const pin = h('button.menu-pin', { type: 'button' }, icon('pin', { size: 15 }));
      const paintPin = () => {
        pin.setAttribute('aria-pressed', String(pinned(a)));
        pin.setAttribute('aria-label', trf("Pin {0} to the top bar", labelOf(a)));
        pin.title = pinned(a) ? tr("Unpin from the top bar") : tr("Pin to the top bar");
      };
      paintPin();
      pin.addEventListener('click', () => {
        togglePin(a);
        paintPin();
      });
      return h('div.menu-row', {}, item, pin);
    };
    const toggle = (p: (typeof PANELS)[number]) => {
      const item = h(
        'button.menu-item.menu-toggle.ui-row',
        { type: 'button', role: 'menuitemcheckbox' },
        h('span.mi-icon', {}, icon(p.icon)),
        h('span.mi-label', {}, p.label),
        h('span.ui-switch', { 'aria-hidden': 'true' }),
      );
      const knob = item.querySelector('.ui-switch')!;
      const paint = () => {
        item.setAttribute('aria-checked', String(settings.hud[p.id]));
        knob.setAttribute('aria-checked', String(settings.hud[p.id]));
      };
      paint();
      item.addEventListener('click', () => {
        setPanel(p.id, !settings.hud[p.id]);
        paint();
      });
      return item;
    };
    const section = (name: string, rows: HTMLElement[]) => (rows.length ? [h('div.menu-sec', {}, name), ...rows] : []);
    const rows = (s: HudAction['section']) => actions.filter((a) => a.section === s && offered(a)).map(row);
    const el = h(
      'div.hud-menu',
      { role: 'menu', 'aria-label': tr("Menu") },
      h('div.menu-col', {}, ...section(tr("Open"), rows('Open')), ...section(tr("Together"), rows('Together'))),
      h('div.menu-col', {}, ...section(tr("Show on screen"), PANELS.filter((p) => !visiting() || VISITOR_PANELS.has(p.id)).map(toggle)), ...section(tr("Office"), rows('Office'))),
    );
    // On the window, so the keys work wherever focus is while the menu is up.
    const onKey = (e: KeyboardEvent) => menuKey(el, e);
    menu = openModal(el, {
      // A dropdown under ☰, which closes it again, like a click anywhere else.
      closeButton: false,
      onClose: () => {
        menu = null;
        menuBtn.setAttribute('aria-expanded', 'false');
        window.removeEventListener('keydown', onKey, true);
      },
    });
    window.addEventListener('keydown', onKey, true);
    menu.backdrop.classList.add('menu-backdrop');
    menuBtn.setAttribute('aria-expanded', 'true');
    // Hangs under the ☰ button.
    const r = menuBtn.getBoundingClientRect();
    el.style.top = `${r.bottom + 8}px`;
    el.style.right = `${Math.max(8, window.innerWidth - r.right)}px`;
    el.style.maxHeight = `${window.innerHeight - r.bottom - 20}px`;
    el.querySelector<HTMLElement>('.menu-item')?.focus();
  }

  /** Arrows walk the menu, → reaches a row's pin, and Tab closes it like Esc. */
  function menuKey(el: HTMLElement, e: KeyboardEvent) {
    const items = [...el.querySelectorAll<HTMLElement>('.menu-item')];
    const at = document.activeElement as HTMLElement | null;
    const onPin = !!at?.classList.contains('menu-pin');
    const i = items.indexOf((onPin ? at!.previousElementSibling : at) as HTMLElement);
    let next: Element | null | undefined;
    switch (e.key) {
      case 'ArrowDown':
        next = items[(i + 1) % items.length];
        break;
      case 'ArrowUp':
        next = items[(i < 0 ? items.length : i) - 1] ?? items[items.length - 1];
        break;
      case 'Home':
        next = items[0];
        break;
      case 'End':
        next = items[items.length - 1];
        break;
      case 'ArrowRight':
        next = onPin ? null : at?.nextElementSibling;
        break;
      case 'ArrowLeft':
        next = onPin ? at?.previousElementSibling : null;
        break;
      case 'Tab':
        // Not on to the office's own Tab, which would open it again, or past the menu to what's behind it.
        e.preventDefault();
        e.stopPropagation();
        menu?.close();
        return;
      default:
        return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (next instanceof HTMLElement) next.focus();
  }

  // The side panels' ✕ is plain text in index.html: draw it from the icon.
  for (const x of document.querySelectorAll('.panel-x')) x.replaceChildren(icon('close', { size: 12 }));
  // A panel's ✕, before the panel's own click (the limits panel reads them again on a click).
  $('hud').addEventListener(
    'click',
    (e) => {
      const x = (e.target as HTMLElement).closest<HTMLElement>('.panel-x');
      if (!x) return;
      e.stopPropagation();
      setPanel(x.dataset.hud as HudPanel, false);
    },
    true,
  );
  for (const t of ['workers', 'peers', 'issues', 'pulls', 'services', 'queue', 'meeting', 'upgrade', 'me', 'floors', 'signins'] as Topic[]) store.on(t, render);
  applyPanels();
  render();
  return { refresh: render, toggleMenu };
}

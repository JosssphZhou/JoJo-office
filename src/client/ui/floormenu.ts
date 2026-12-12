import { floorTitle, floorDescription } from '../shared/project-floors';
import { tr, trf } from '../i18n';
import './floormenu.css';
import { cloneStep, floorPalette } from '../../shared/floors';
import { ROOF, ROOF_NAME } from '../../shared/rooftop';
import type { FloorInfo } from '../../shared/protocol';
import { store } from '../state';
import { observing } from '../shared/hiring';
import { h } from './dom';
import { icon, type IconName } from './kit';

// The floor list that drops down from the project in the corner: every floor of the building, top
// floor first. Picking one takes you straight there, to the same spot in the office you're standing
// in now (from outside it, into that floor's elevator). Adding a project is still the elevator's job.

export interface FloorMenuOptions {
  /** Go to that floor, staying where you are in the office (from outside it, by elevator). */
  go(floorId: string): void;
  /** Open the elevator's panel, to add a project. */
  elevator(): void;
  /** Up to the rooftop bar, by elevator; null on a map with no roof to go up to. */
  roof: (() => void) | null;
  /** The public garage beneath the office; absent on maps without one. */
  garage: (() => void) | null;
  downstairs(): boolean;
}

let current: { el: HTMLElement; close(): void } | null = null;

/** A count with its icon, like the workers waiting on a floor. */
const stat = (glyph: IconName, n: number, title: string, cls?: string) => h('span', { title, class: cls }, icon(glyph, { size: 13 }), String(n));

export function floorMenuOpen(): boolean {
  return !!current;
}

export function closeFloorMenu() {
  current?.close();
}

/** Opens the floor list under `anchor`, or closes it if it's open. */
export function toggleFloorMenu(anchor: HTMLElement, opts: FloorMenuOptions): void {
  if (current) return current.close();
  const el = h('div.floor-menu', { role: 'menu', 'aria-label': tr("Floors") });

  const item = (f: FloorInfo, i: number, here: number) => {
    const isHere = f.id === store.floor && !opts.downstairs();
    const p = floorPalette(f.palette);
    const n = Math.abs(i - here);
    const where = isHere ? tr("you are here") : f.id === store.floor ? tr("your floor") : here < 0 ? '' : trf(i > here ? "{0} floor{1} up" : "{0} floor{1} down", n, n === 1 ? '' : 's');
    const stats: HTMLElement[] = [];
    if (f.cloning) stats.push(h('span', { title: f.clone?.detail ?? tr("Being cloned") }, icon('hourglass', { size: 13 }), cloneStep(f.clone)));
    else {
      if (f.waiting) stats.push(stat('hand', f.waiting, tr("Workers waiting on someone"), 'waiting'));
      if (f.busy) stats.push(stat('hard-hat', f.busy, tr("Working")));
      stats.push(stat('laptop', f.workers, tr("Workers at desks")));
      if (f.people) stats.push(stat('user', f.people, tr("People on this floor")));
    }
    const btn = h(
      'button.floor-item',
      { type: 'button', role: 'menuitem', class: isHere ? 'here' : '', disabled: isHere || f.cloning, title: isHere ? tr("You're on this floor") : f.cloning ? tr("Still being cloned") : undefined },
      h('span.floor-no', { style: `--floor:${p.trim}` }, String(i + 1)),
      h('span.floor-text', {}, h('span.floor-name', {}, floorTitle(f)), h('span.floor-sub', {}, where || (floorDescription(f)))),
      h('span.floor-stats', {}, ...stats),
    );
    btn.addEventListener('click', () => {
      if (isHere || f.cloning) return;
      close();
      opts.go(f.id);
    });
    return btn;
  };

  let rendered = '';
  const render = () => {
    const floors = store.floors;
    const downstairs = opts.downstairs();
    const people = [...store.peers.values()].filter((p) => p.floor === ROOF).length;
    // Federation repeats floor snapshots while peers move. Preserve the buttons under the pointer
    // unless their displayed data or destination availability actually changed.
    const next = JSON.stringify([store.floor, downstairs, people, observing(), floors.map(f => [
      f.id, floorTitle(f), floorDescription(f), f.palette, f.cloning, f.clone?.step, f.clone?.detail, f.clone?.percent,
      f.waiting, f.busy, f.workers, f.people,
    ])]);
    if (next === rendered) return;
    rendered = next;
    const scrollTop = el.scrollTop;
    const here = floors.findIndex((f) => f.id === store.floor);
    const add = h('button.floor-item.add', { type: 'button', role: 'menuitem' }, h('span.floor-no', {}, icon('arrow-up-down', { size: 16 })), h('span.floor-text', {}, h('span.floor-name', {}, tr("Elevator")), h('span.floor-sub', {}, observing() ? '' : tr("Add a project…"))));
    add.addEventListener('click', () => {
      close();
      opts.elevator();
    });
    // Top floor first, the way a building's directory reads, and the roof over them.
    const items = floors.map((f, i) => item(f, i, here)).reverse();
    const onRoof = store.floor === ROOF;
    const roof = h(
      'button.floor-item',
      { type: 'button', role: 'menuitem', class: onRoof ? 'here' : '', disabled: onRoof, title: onRoof ? tr("You're up on the roof") : tr("Take the elevator up to the roof") },
      h('span.floor-no.special', {}, icon('martini', { size: 16 })),
      h('span.floor-text', {}, h('span.floor-name', {}, tr(ROOF_NAME)), h('span.floor-sub', {}, onRoof ? tr("you are here") : '')),
      h('span.floor-stats', {}, people ? stat('user', people, tr("People up there")) : ''),
    );
    roof.addEventListener('click', () => {
      if (onRoof) return;
      close();
      opts.roof?.();
    });
    const garage = h('button.floor-item', { type: 'button', role: 'menuitem', class: downstairs ? 'here' : '', disabled: downstairs },
      h('span.floor-no.special', {}, icon('car', { size: 16 })),
      h('span.floor-text', {}, h('span.floor-name', {}, tr("Garage")), h('span.floor-sub', {}, downstairs ? tr("you are here") : '')));
    garage.addEventListener('click', () => {
      if (downstairs) return;
      close();
      opts.garage?.();
    });
    const built = floors.some(f => !f.cloning);
    el.replaceChildren(h('div.floor-menu-head', {}, icon('building', { size: 14 }), trf("{0} floor{1}", floors.length, floors.length === 1 ? '' : 's')), ...(built && opts.roof ? [roof] : []), ...items, ...(built && opts.garage ? [garage] : []), add);
    el.scrollTop = scrollTop;
  };

  const place = () => {
    const r = anchor.getBoundingClientRect();
    el.style.left = `${r.left}px`;
    el.style.top = `${r.bottom + 8}px`;
  };

  const onDown = (e: PointerEvent) => {
    const t = e.target as Node;
    if (!el.contains(t) && !anchor.contains(t)) close();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };
  const offs = [store.on('floors', render), store.on('floor', render), store.on('peers', render)];
  const close = () => {
    if (current?.el !== el) return;
    current = null;
    el.remove();
    anchor.classList.remove('open');
    window.removeEventListener('pointerdown', onDown, true);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', place);
    for (const off of offs) off();
  };
  render();
  document.body.append(el);
  place();
  anchor.classList.add('open');
  window.addEventListener('pointerdown', onDown, true);
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', place);
  current = { el, close };
}

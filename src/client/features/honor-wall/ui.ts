import { tr, trf } from '../../i18n';
// The honor wall's window (E at the wall): this week's ranking with a bar for each, the building's count and the
// day each milestone was reached, and the trophies of the weeks before. Names and numbers only, the same as the
// wall; it follows the office while it's open.
import type { HonorWall } from '../../../shared/honor-wall';
import { h, openModal, type Modal } from '../../ui/dom';
import { icon } from '../../ui/kit';
import { store } from '../../state';
import { plaqueLine, plateLines, weekRange } from './paint';
import './ui.css';

function ranking(wall: HonorWall | null): HTMLElement {
  const week = wall?.weeks[0];
  const head = h('div.honor-head', {}, h('h3', {}, tr('This week')), week ? h('span.ui-tag', {}, weekRange(week.week)) : '');
  if (!wall?.ranking.length) {
    const why = week?.merged ? trf('{0} merged this week, none of them matched to an employee yet', week.merged) : tr('No merges this week yet: whoever merges first leads');
    return h('section.honor-section', {}, head, h('p.ui-empty', {}, why));
  }
  const most = Math.max(...wall.ranking.map((r) => r.count));
  return h(
    'section.honor-section',
    {},
    head,
    h(
      'ol.honor-ranking',
      {},
      ...wall.ranking.map((r, i) =>
        h(
          'li.honor-rank',
          { class: i === 0 ? 'first' : undefined },
          h('span.honor-place', {}, String(i + 1)),
          h('span.honor-name', { title: r.name }, r.name),
          h('span.honor-bar', {}, h('span', { style: `width: ${Math.max(6, Math.round((r.count / most) * 100))}%` })),
          h('span.honor-count', {}, trf('{0} merged', r.count)),
        ),
      ),
    ),
  );
}

function milestones(wall: HonorWall | null): HTMLElement {
  const total = wall?.total ?? 0;
  return h(
    'section.honor-section',
    {},
    h('div.honor-head', {}, h('h3', {}, tr('Milestones')), h('span.ui-tag', {}, trf('{0} shipped', total))),
    h(
      'ul.honor-milestones',
      {},
      ...(wall?.milestones ?? []).map((m) =>
        h('li.honor-milestone', { class: m.reached ? 'lit' : undefined }, h('b', {}, String(m.goal)), h('span', {}, plaqueLine(m.goal, m.reached, total))),
      ),
    ),
  );
}

function pastWeeks(wall: HonorWall | null): HTMLElement {
  const past = (wall?.weeks ?? []).slice(1);
  return h(
    'section.honor-section',
    {},
    h('div.honor-head', {}, h('h3', {}, tr('Weeks before'))),
    h(
      'ul.honor-weeks',
      {},
      ...past.map((w) => {
        const { name, empty } = plateLines(w, false);
        const count = w.top ? trf('{0} merged', w.top.count) : w.merged ? trf('{0} in all', w.merged) : '';
        return h('li.honor-week', { class: w.top ? undefined : 'none' }, h('span.ui-tag', {}, weekRange(w.week)), h('span.honor-name', { title: name ?? empty }, name ?? empty ?? ''), h('span.honor-count', {}, count));
      }),
    ),
  );
}

/** Opens the honor wall's window. */
export function openHonorWall(): Modal {
  const body = h('div.ui-body');
  const render = () => {
    const wall = store.honorWall;
    body.replaceChildren(ranking(wall), milestones(wall), pastWeeks(wall), h('p.ui-note', {}, tr('A merge the office can’t match to an employee counts for the building only')));
  };
  const el = h('div.ui-window.honor-wall', { role: 'dialog', 'aria-label': tr('Honor wall') }, h('header.ui-titlebar', {}, icon('trophy'), h('h2', {}, tr('Honor wall'))), body);
  render();
  return openModal(el, { doing: tr('🏆 reading the honor wall'), onClose: store.on('honorWall', render) });
}

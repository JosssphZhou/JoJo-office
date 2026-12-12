import { tr, trf } from '../i18n';
// ⚙️ Settings' Outside, under Building: what the sky's doing, and which clock it keeps, for everyone
// (see server/sky.ts).
import type { Net } from '../net';
import { store } from '../state';
import { h } from './dom';
import { icon, withIcon, type IconName } from './kit';
import { describeSky } from '../world/sky';

/** describeSky starts with a weather emoji; Settings shows the matching icon in its place. */
const SKY_ICON: Record<string, IconName> = { '\u2600': 'sun', '\u{1F319}': 'moon', '\u2601': 'cloud', '\u{1F327}': 'cloud-rain', '\u26C8': 'cloud-lightning', '\u{1F328}': 'cloud-snow', '\u{1F32B}': 'cloud-fog' };
const skyLine = (text: string): (Node | string)[] => {
  const first = String.fromCodePoint(text.codePointAt(0) ?? 0);
  const glyph = SKY_ICON[first];
  return glyph ? [icon(glyph), text.slice(first.length).replace(/^\uFE0F?\s*/, '')] : [text];
};

/**
 * The setting, made by `frame` from what goes in it: the sky now (`outside`, see describeSky), the
 * real time of day or a whole day and night every hour as buttons. Kept up to date until `off`.
 */
export function outsideSetting(net: Net, outside: { now: string; live: boolean }, frame: (body: Node[]) => HTMLElement): { section: HTMLElement; off: () => void } {
  const row = h('div.ui-seg', { role: 'radiogroup', 'aria-label': tr("The sky’s clock") });
  const now = h('p.outside-now.ui-problem');
  const paint = () => {
    const real = !!store.sky?.realTime;
    now.replaceChildren(...skyLine(store.sky ? describeSky(store.sky) : outside.now));
    row.replaceChildren(
      ...[true, false].map((r) =>
        h(
          'button.ui-chip',
          {
            type: 'button',
            role: 'radio',
            'aria-checked': String(real === r),
            class: real === r ? 'on' : '',
            onclick: () => r !== !!store.sky?.realTime && net.send({ t: 'sky.clock', real: r }),
          },
          ...(r ? withIcon('clock', tr("Real time (24 h)")) : withIcon('sun', tr("A day every hour"))),
        ),
      ),
    );
  };
  paint();
  return { section: frame([now, row]), off: store.on('sky', paint) };
}

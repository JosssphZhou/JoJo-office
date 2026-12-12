// The pieces ⚙️ Settings' rows are made of (see settings.ts).

import { h } from './dom';
import { withIcon, type IconName } from './kit';

/** A row of capsules to pick one of `options` from, each with an icon if it has one. `get` says which is picked now, and `set` picks another. */
export function choiceRow<T>(label: string, options: readonly (readonly [value: T, label: string, icon?: IconName])[], get: () => T, set: (value: T) => void): HTMLElement {
  const row = h('div.ui-seg', { role: 'radiogroup', 'aria-label': label });
  const paint = () =>
    row.replaceChildren(
      ...options.map(([value, text, glyph]) =>
        h(
          'button.ui-chip',
          {
            type: 'button',
            role: 'radio',
            'aria-checked': String(get() === value),
            class: get() === value ? 'on' : '',
            onclick: () => {
              if (get() === value) return;
              set(value);
              paint();
            },
          },
          ...(glyph ? withIcon(glyph, text) : [text]),
        ),
      ),
    );
  paint();
  return row;
}

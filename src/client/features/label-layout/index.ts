import type { Ctx } from '../../core/context';
import type { Parts } from '../../core/parts';
import { mountAnchoredLabels } from './anchored';
import { mountLegacyLabelLayout } from './legacy';

/** Diagnostic comparison switch; both modes read the same live observer data. */
export function installLabelLayout(ctx: Ctx, parts: Pick<Parts, 'views' | 'needsYou' | 'dog' | 'cat'>, selected: () => string | undefined) {
  if (new URLSearchParams(location.search).get('labels') === 'legacy') mountLegacyLabelLayout(ctx, parts, selected);
  else mountAnchoredLabels(ctx, parts, selected);
}

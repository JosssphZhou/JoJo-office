import type { Ctx } from '../../core/context';
import type { Stage } from '../../core/scene';
import { clearQuality, readQuality, saveQuality, type Quality } from '../../graphics-quality';
import { TERMINAL_MODE } from '../../render-policy';
import { tr, trf } from '../../i18n';
import { h } from '../../ui/dom';
import { choiceRow } from '../../ui/settings-rows';
import { registerPersonalSetting } from '../../ui/settings-sections';
import { AutoQuality } from './auto';
import { applyQuality } from './graphics';

const NAMES: Record<Quality, string> = { low: 'Low', medium: 'Medium', high: 'High' };

let auto: AutoQuality | undefined;
/** The first frames are being timed to pick a tier: the frame loop keeps them at full speed meanwhile. */
export const qualityProbing = (): boolean => auto?.probing ?? false;

export interface QualityDeps {
  /** Offers the 2D view (/lite), where even the lowest tier is too slow (see main.ts). */
  offer2d(why: 'slow'): void;
}

export function installQuality(ctx: Ctx, stage: Stage, deps: QualityDeps) {
  // The terminal browser and the desktop app keep their own defaults: only the player's choice changes them.
  const picks = !TERMINAL_MODE && !/Electron|terminal-browser/i.test(navigator.userAgent);
  let chosen = readQuality();
  if (chosen) applyQuality(stage, chosen, window.devicePixelRatio);
  // The tier in use, on the page, for anyone checking which one automatic picked.
  const mark = () => {
    document.documentElement.dataset.quality = quality.quality;
    document.documentElement.dataset.qualityAuto = String(!quality.manual);
  };
  const quality = (auto = new AutoQuality(chosen, {
    apply: (q) => {
      applyQuality(stage, q, window.devicePixelRatio);
      mark();
    },
    offer2d: () => deps.offer2d('slow'),
  }, picks));
  if (picks || chosen) mark();

  // Frames of a hidden or unfocused window, or behind the loading screen, are slow on purpose.
  if (!TERMINAL_MODE) ctx.ticks.add('pre', ({ now, delta }) => {
    if (document.hidden || !document.hasFocus() || document.getElementById('loading')) return;
    quality.frame(now, delta * 1000, ctx.player.moving);
  });

  registerPersonalSetting(() => {
    // Shown only when the choice could not be saved; otherwise the row says everything.
    const note = h('p.ui-note', { hidden: true });
    type Pick = Quality | 'auto' | undefined;
    const options: [Pick, string][] = [['low', tr('Low')], ['medium', tr('Medium')], ['high', tr('High')]];
    // Automatic says which tier it's on, once the first frames have picked one.
    const tier = quality.autoTier;
    if (picks) options.unshift(['auto', tier ? trf('Auto ({0})', tr(NAMES[tier])) : tr('Auto')]);
    const current = (): Pick => (picks ? (quality.manual ? quality.quality : 'auto') : chosen ?? (TERMINAL_MODE ? undefined : 'high'));
    const row = choiceRow<Pick>(tr('Graphics quality'), options, current, (value) => {
      if (!value) return;
      chosen = value === 'auto' ? undefined : value;
      const saved = chosen ? saveQuality(chosen) : clearQuality();
      quality.choose(chosen);
      note.textContent = saved ? '' : tr('Applied for this visit. Browser storage is unavailable, so this choice could not be saved.');
      note.hidden = saved;
    });
    return { title: tr('Graphics quality'), body: [row, note] };
  });
}

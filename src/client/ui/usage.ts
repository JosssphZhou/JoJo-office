import { tr, trf } from '../i18n';
import { fmtCost, fmtTokens, tokensOf, type AgentProvider, type Usage } from '../../shared/protocol';
import { store } from '../state';
import { $, h } from './dom';
import { providerUsageState, providerUsageTracked, resolvedProvider } from './provider';

export { fmtCost, fmtTokens, tokensOf };

function displayedCost(u: Usage): string {
  return u.costKnown === false ? tr("cost unavailable") : fmtCost(u.cost);
}

/** e.g. "$0.42, 38k tokens"; OpenCode's amount is explicitly an estimate. */
export function usageLabel(u: Usage, provider: AgentProvider = 'claude'): string {
  const money = provider === 'codex' && u.costKnown !== true
    ? tr("cost unavailable")
    : u.costKnown === false
      ? tr("cost unavailable")
      : `${fmtCost(u.cost)}${provider === 'opencode' ? tr(" reported") : ''}`;
  // DeepSeek Harness reports what is in the context window, not a token split.
  if (provider === 'dsh') {
    const window = u.contextSize !== undefined ? ` / ${fmtTokens(u.contextSize)}` : '';
    const spend = u.costKnown === true ? `${fmtCost(u.cost)}\u2003` : '';
    return trf("{0}{1}{2}{3} context", u.incomplete ? tr("Partial: ") : '', spend, fmtTokens(tokensOf(u)), window);
  }
  return trf("{0}{1} · {2} tokens", u.incomplete ? tr("Partial: ") : "", money, fmtTokens(tokensOf(u)));
}

/** The breakdown behind a figure, for a tooltip. */
export function usageTitle(u: Usage, provider: AgentProvider = 'claude'): string {
  const money = provider === 'codex' && u.costKnown !== true ? tr("cost unavailable") : u.costKnown === false ? tr("cost unavailable") : fmtCost(u.cost);
  const calls = provider === 'codex' || u.callsKnown === false
    ? tr("API call count unavailable")
    : provider === 'opencode'
      ? trf("{0} reported call{1}", u.calls, u.calls === 1 ? '' : 's')
      : trf("{0} API call{1}", u.calls, u.calls === 1 ? '' : 's');
  const dshContext = u.contextSize !== undefined ? trf("{0} of {1} context tokens", fmtTokens(tokensOf(u)), fmtTokens(u.contextSize)) : trf("{0} context tokens", fmtTokens(tokensOf(u)));
  return [
    ...(u.incomplete ? [tr("Partial metrics")] : []),
    provider === 'codex'
      ? trf("Codex {0}; {1}", money, calls)
      : provider === 'opencode'
        ? trf("OpenCode estimate {0}; {1}", money, calls)
        : provider === 'dsh'
          ? trf("DeepSeek Harness context usage from ACP: {0}; session cost {1}; {2}", dshContext, u.costKnown === true ? money : 'unavailable', calls)
          : trf("{0} over {1}", money, calls),
    trf("input {0} · output {1}", fmtTokens(u.input), fmtTokens(u.output)),
    trf("reasoning {0}", fmtTokens(u.reasoning ?? 0)),
    trf("cache write {0} · cache read {1}", fmtTokens(u.cacheWrite), fmtTokens(u.cacheRead)),
  ].join('\n');
}

export function overBudget(): boolean {
  const s = store.usage;
  return s.budget !== undefined && s.today.cost >= s.budget;
}

/** New hires are refused: the daily budget is spent and the office runs with --budget-pause. */
export const hiringPaused = () => store.usage.pauseHiring && overBudget();

/** The sidebar's spend lines: what the workers at their desks cost, today's total and the budget. */
export function renderUsage() {
  const s = store.usage;
  let now = 0;
  let currentOpenCodeCost = 0;
  let currentOpenCodeTokens = 0;
  let currentOpenCodeInput = 0;
  let currentOpenCodeOutput = 0;
  let currentOpenCodeReasoning = 0;
  let currentOpenCodeCacheWrite = 0;
  let currentOpenCodeCacheRead = 0;
  let currentOpenCodeReports = 0;
  let currentOpenCodeCostUnknown = false;
  let currentOpenCodeIncomplete = false;
  let openCodeWaiting = false;
  let currentCodexCost = 0;
  let currentCodexTokens = 0;
  let currentCodexInput = 0;
  let currentCodexOutput = 0;
  let currentCodexReasoning = 0;
  let currentCodexCacheWrite = 0;
  let currentCodexCacheRead = 0;
  let currentCodexReports = 0;
  let currentCodexCostUnknown = false;
  let currentCodexIncomplete = false;
  let codexWaiting = false;
  let currentDshTokens = 0;
  let currentDshContext = 0;
  let currentDshReports = 0;
  let currentDshCost = 0;
  let currentDshCostKnown = false;
  let dshWaiting = false;
  let untracked = false;
  for (const w of store.workers.values()) {
    if (w.kind !== 'agent') continue;
    const provider = resolvedProvider(w.provider, store.project);
    const state = providerUsageState(provider, store.project, w.usage);
    if (state === 'untracked') untracked = true;
    if (provider === 'opencode') {
      if (!w.usage) {
        openCodeWaiting = true;
        continue;
      }
      currentOpenCodeReports++;
      if (w.usage.incomplete) currentOpenCodeIncomplete = true;
      currentOpenCodeTokens += tokensOf(w.usage);
      currentOpenCodeInput += w.usage.input;
      currentOpenCodeOutput += w.usage.output;
      currentOpenCodeReasoning += w.usage.reasoning ?? 0;
      currentOpenCodeCacheWrite += w.usage.cacheWrite;
      currentOpenCodeCacheRead += w.usage.cacheRead;
      if (w.usage.costKnown === false) currentOpenCodeCostUnknown = true;
      else currentOpenCodeCost += w.usage.cost;
    }
    if (provider === 'codex') {
      if (!w.usage) {
        codexWaiting = true;
        continue;
      }
      currentCodexReports++;
      if (w.usage.incomplete) currentCodexIncomplete = true;
      currentCodexTokens += tokensOf(w.usage);
      currentCodexInput += w.usage.input;
      currentCodexOutput += w.usage.output;
      currentCodexReasoning += w.usage.reasoning ?? 0;
      currentCodexCacheWrite += w.usage.cacheWrite;
      currentCodexCacheRead += w.usage.cacheRead;
      if (w.usage.costKnown !== true) currentCodexCostUnknown = true;
      else currentCodexCost += w.usage.cost;
    }
    if (provider === 'dsh') {
      if (!w.usage) {
        dshWaiting = true;
        continue;
      }
      currentDshReports++;
      currentDshTokens += tokensOf(w.usage);
      if (w.usage.contextSize !== undefined) currentDshContext = Math.max(currentDshContext, w.usage.contextSize);
      if (w.usage.costKnown === true) {
        currentDshCost += w.usage.cost;
        currentDshCostKnown = true;
      }
    }
    if (providerUsageTracked(provider, store.project, w.usage) && w.usage?.costKnown !== false && !w.usage?.incomplete) now += w.usage?.cost ?? 0;
  }
  const head = $('workers-cost');
  head.textContent = now > 0 ? fmtCost(now) : '';

  const el = $('usage');
  const any = s.total.calls > 0 || s.budget !== undefined || untracked || currentOpenCodeReports > 0 || openCodeWaiting || currentCodexReports > 0 || codexWaiting || currentDshReports > 0 || dshWaiting;
  el.classList.toggle('hidden', !any);
  if (!any) return;
  const over = overBudget();
  el.classList.toggle('over', over);
  const rows: HTMLElement[] = [];
  if (s.total.calls > 0 || s.budget !== undefined) {
    rows.push(
      h(
        'div.row',
        {},
        h('span', {}, tr("💸 Claude Code today")),
        h('b', { title: usageTitle(s.today, 'claude') }, displayedCost(s.today)),
        s.budget !== undefined ? h('span.muted', {}, trf("of {0}", fmtCost(s.budget))) : h('span.muted', {}, trf("· {0} tokens", fmtTokens(tokensOf(s.today)))),
      ),
    );
  }
  if (s.budget !== undefined) {
    const pct = Math.min(100, (s.today.cost / s.budget) * 100);
    const state = over ? tr("Budget spent") : trf("{0}% of today's budget", Math.round(pct));
    rows.push(h('div.budget', { class: over ? 'over' : pct >= 80 ? 'near' : '', title: state, role: 'progressbar', 'aria-valuenow': Math.round(pct) }, h('div.fill', { style: `width:${pct}%` })));
  }
  if (s.total.calls > 0 || s.budget !== undefined) rows.push(h('div.row.muted', { title: usageTitle(s.total, 'claude') }, trf("Claude Code all time {0} · {1} tokens", displayedCost(s.total), fmtTokens(tokensOf(s.total)))));
  if (currentOpenCodeReports > 0) {
    const amount = currentOpenCodeCostUnknown ? tr("cost unavailable") : trf("{0} reported", fmtCost(currentOpenCodeCost));
    rows.push(
      h(
        'div.row.muted',
        {
          title: [
            trf("input {0} · output {1}", fmtTokens(currentOpenCodeInput), fmtTokens(currentOpenCodeOutput)),
            trf("reasoning {0}", fmtTokens(currentOpenCodeReasoning)),
            trf("cache write {0} · cache read {1}", fmtTokens(currentOpenCodeCacheWrite), fmtTokens(currentOpenCodeCacheRead)),
          ].join('\n'),
        },
        trf("OpenCode {0} {1} · {2} tokens", currentOpenCodeIncomplete ? "partial" : tr("current desks"), amount, fmtTokens(currentOpenCodeTokens)),
      ),
    );
  }
  if (openCodeWaiting) rows.push(h('div.row.muted', {}, tr("OpenCode metrics waiting for first report")));
  if (currentCodexReports > 0) {
    const amount = currentCodexCostUnknown ? tr("cost unavailable") : fmtCost(currentCodexCost);
    rows.push(
      h(
        'div.row.muted',
        {
          title: [
            trf("input {0} · output {1}", fmtTokens(currentCodexInput), fmtTokens(currentCodexOutput)),
            trf("reasoning {0}", fmtTokens(currentCodexReasoning)),
            trf("cache write {0} · cache read {1}", fmtTokens(currentCodexCacheWrite), fmtTokens(currentCodexCacheRead)),
          ].join('\n'),
        },
        trf("Codex {0} {1} · {2} tokens", currentCodexIncomplete ? 'partial' : tr("current desks"), amount, fmtTokens(currentCodexTokens)),
      ),
    );
  }
  if (codexWaiting) rows.push(h('div.row.muted', {}, tr("Codex metrics waiting for first report")));
  if (currentDshReports > 0) {
    const context = currentDshContext > 0 ? ` / ${fmtTokens(currentDshContext)}` : '';
    const spend = currentDshCostKnown ? `${fmtCost(currentDshCost)}\u2003` : '';
    rows.push(
      h(
        'div.row.muted',
        {
          title: trf("{0} worker{1} · {2}{3} context tokens", currentDshReports, currentDshReports === 1 ? '' : 's', fmtTokens(currentDshTokens), context),
        },
        trf("DeepSeek Harness current desks {0}{1}{2} context", spend, fmtTokens(currentDshTokens), context),
      ),
    );
  }
  if (dshWaiting) rows.push(h('div.row.muted', {}, tr("DeepSeek Harness metrics waiting for first report")));
  if (untracked) {
    rows.push(h('div.row.muted', {}, tr("Custom usage untracked")));
  }
  el.replaceChildren(...rows);
}

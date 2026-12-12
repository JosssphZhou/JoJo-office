// Writes an HTML page of every icon in the kit with its name, for choosing one or checking them side by side:
//   node --import tsx scripts/icon-sheet.mjs <output.html>
// Open it in a browser. Add ?dark to the address to see it dark. It uses the kit's own styles.
import { readFileSync, writeFileSync } from 'node:fs';
import { ICONS, iconSvg } from '../src/client/ui/kit/icons.ts';

const [out] = process.argv.slice(2);
if (!out) throw new Error('usage: node --import tsx scripts/icon-sheet.mjs <output.html>');
const css = ['theme.css', 'components.css'].map((f) => readFileSync(new URL(`../src/client/ui/kit/${f}`, import.meta.url), 'utf8')).join('\n');
const cell = ({ name }) => `<div class="cell" title="${name}">${iconSvg(name, { size: 22 })}<span>${name}</span></div>`;
const group = (source, title) => `<h2>${title} <small>${ICONS.filter((i) => i.source === source).length}</small></h2><div class="grid">${ICONS.filter((i) => i.source === source).map(cell).join('')}</div>`;
writeFileSync(
  out,
  `<!doctype html><meta charset="utf-8"><title>Icons</title><style>${css}
body { margin: 0; padding: 24px 28px; font-family: var(--ui-font); background: var(--ui-bg); color: var(--ui-ink); color-scheme: light dark; }
h1 { margin: 0 0 4px; font-size: 20px; font-weight: 600; } p { margin: 0 0 20px; color: var(--ui-muted); font-size: 13px; }
h2 { margin: 24px 0 10px; font-size: 15px; font-weight: 600; } h2 small { color: var(--ui-faint); font-weight: 400; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(112px, 1fr)); gap: 6px; }
.cell { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 14px 6px 10px; background: var(--ui-card); border: 0.5px solid var(--ui-hair); border-radius: var(--ui-r-row); }
.cell span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; font: 400 10.5px/1 var(--ui-mono); color: var(--ui-muted); white-space: nowrap; }
</style><script>if (location.search.includes('dark')) document.documentElement.dataset.uiTheme = 'dark'; if (location.search.includes('light')) document.documentElement.dataset.uiTheme = 'light';</script>
<h1>Icons</h1><p>24 grid, 2.3 round stroke. ${ICONS.length} in all; the round-core ones are this project's own, lucide's fill in the rest.</p>
${group('round-core', 'round-core')}${group('lucide', 'lucide')}`,
);
console.log(`${ICONS.length} icons -> ${out}`);

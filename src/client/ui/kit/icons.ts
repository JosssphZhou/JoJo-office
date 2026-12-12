// The office's icons: one stroke, one grid. openmy's round-core icons first (rounded, 24 grid, a 2.7 round stroke for the game look, a
// filled dot in a few places), then lucide's to fill what they lack, all drawn the same way so they sit side by side.
// `icon('bell')` is an element to append, `iconSvg('bell')` the same as a string for innerHTML and canvas.
// The list of names to pick from is docs/界面设计.md; the code is `ICONS` below.
import { LUCIDE_ICONS } from './icons-lucide';
import { ROUND_CORE } from './icons-round';

/** The shapes inside an icon's svg: a tag and its attributes each. */
export type IconNodes = ReadonlyArray<readonly [tag: string, attrs: Readonly<Record<string, string>>]>;

export type IconName = keyof typeof ROUND_CORE | keyof typeof LUCIDE_ICONS;

export interface IconOptions {
  /** Pixels across and down (default 16). */
  size?: number;
  /** Stroke on the 24 grid (default 2.7). */
  strokeWidth?: number;
  /** Extra class names after `ui-icon`. */
  className?: string;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
export const ICON_STROKE = 2.7;
const ROUND: Readonly<Record<string, IconNodes | { width: number; nodes: IconNodes }>> = ROUND_CORE;
const LUCIDE: Readonly<Record<string, IconNodes>> = LUCIDE_ICONS;

/** Every icon: its name and which set it comes from. A name in both sets is the round-core one. */
export const ICONS: ReadonlyArray<{ name: IconName; source: 'round-core' | 'lucide' }> = [
  ...Object.keys(ROUND_CORE).map((name) => ({ name: name as IconName, source: 'round-core' as const })),
  ...Object.keys(LUCIDE_ICONS).filter((name) => !(name in ROUND_CORE)).map((name) => ({ name: name as IconName, source: 'lucide' as const })),
].sort((a, b) => a.name.localeCompare(b.name));

function find(name: IconName): { nodes: IconNodes; width: number } {
  const round = ROUND[name];
  if (round) return 'nodes' in round ? { nodes: round.nodes, width: round.width } : { nodes: round, width: ICON_STROKE };
  return { nodes: LUCIDE[name], width: ICON_STROKE };
}

/** The shapes of an icon and its stroke width on the 24 grid, for drawing it somewhere other than the DOM (a canvas texture in the 3D scene). */
export function iconNodes(name: IconName): { nodes: IconNodes; width: number } {
  return find(name);
}

/** An icon as an svg element. It takes the text color of where it is. */
export function icon(name: IconName, options: IconOptions = {}): SVGSVGElement {
  const { nodes, width } = find(name);
  const svg = document.createElementNS(SVG_NS, 'svg');
  const size = String(options.size ?? 16);
  const set = (el: Element, attrs: Record<string, string>) => Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
  set(svg, { viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': String(options.strokeWidth ?? width), 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false', class: `ui-icon ${options.className ?? ''}`.trim() });
  for (const [tag, attrs] of nodes) {
    const shape = document.createElementNS(SVG_NS, tag);
    set(shape, attrs as Record<string, string>);
    svg.append(shape);
  }
  return svg;
}

/** The same icon as markup. */
export function iconSvg(name: IconName, options: IconOptions = {}): string {
  const { nodes, width } = find(name);
  const size = options.size ?? 16;
  const shapes = nodes.map(([tag, attrs]) => `<${tag} ${Object.entries(attrs).map(([k, v]) => `${k}="${v}"`).join(' ')}/>`).join('');
  return `<svg class="ui-icon${options.className ? ` ${options.className}` : ''}" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="${options.strokeWidth ?? width}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${shapes}</svg>`;
}

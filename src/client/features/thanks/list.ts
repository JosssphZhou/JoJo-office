import { tr } from '../../i18n';

// The projects the office is built on, in the order the thanks wall and its window list them. `by` is who made
// it, as the wall shows it; `holder` is who holds its copyright, as its license file says; `license` is the
// SPDX name. README.md's 致谢 and Acknowledgements sections list the same projects.

export interface Thanks {
  name: string;
  by: string;
  holder: string;
  license: string;
  url: string;
  /** What it gave the office, in a few words. */
  what(): string;
}

export const THANKS: readonly Thanks[] = [
  { name: 'agent-office', by: 'Web Dev Cody', holder: 'AgentSystemLabs', license: 'MIT', url: 'https://github.com/AgentSystemLabs/agent-office', what: () => tr("The office and its maps") },
  { name: 'herdr', by: 'herdrdev', holder: 'herdrdev', license: 'Apache-2.0', url: 'https://herdr.dev', what: () => tr("Terminal multiplexer") },
  { name: 'lolPing', by: 'darrenprx', holder: 'Danrui Meng', license: 'MIT', url: 'https://github.com/darrenprx/lolPing', what: () => tr("The ping wheel's code") },
  { name: 'Kenney', by: 'Kenney', holder: 'Kenney', license: 'CC0-1.0', url: 'https://kenney.nl/assets/furniture-kit', what: () => tr("Furniture and assets") },
  { name: 'Lucide', by: 'Lucide Contributors', holder: 'Lucide Icons and Contributors', license: 'ISC', url: 'https://lucide.dev', what: () => tr("Interface icons") },
  { name: 'Feather', by: 'Cole Bemis', holder: 'Cole Bemis', license: 'MIT', url: 'https://feathericons.com', what: () => tr("The icons Lucide grew from") },
  { name: 'Fredoka', by: 'Milena Brandão, Ben Nathan', holder: 'The Fredoka Project Authors', license: 'OFL-1.1', url: 'https://github.com/hafontia/Fredoka-One', what: () => tr("The rounded Latin font") },
  { name: 'three.js', by: 'mrdoob', holder: 'three.js authors', license: 'MIT', url: 'https://threejs.org', what: () => tr("The 3D engine") },
  { name: 'xterm.js', by: 'xterm.js authors', holder: 'The xterm.js authors', license: 'MIT', url: 'https://xtermjs.org', what: () => tr("Terminals in the browser") },
  { name: 'Excalidraw', by: 'Excalidraw', holder: 'Excalidraw', license: 'MIT', url: 'https://excalidraw.com', what: () => tr("Whiteboard drawing") },
];

/** The only places a row may send the browser: each project's own page. */
export const THANKS_URLS: ReadonlySet<string> = new Set(THANKS.map((t) => t.url));

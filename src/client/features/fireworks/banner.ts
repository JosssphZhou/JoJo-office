// The banner that crosses the top of the screen when a pull request merges: a little biplane towing「已合并 #4 任务名」.
// Plain HTML over the 3D picture, so the words are crisp and it shows in every picture taken of the page.

import { bannerText } from './logic';
import './ui.css';

const NS = 'http://www.w3.org/2000/svg';
const INK = '#2b2d42';

/** The plane, drawn the way the office is: flat colors, thick ink round everything. */
function plane(): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 130 70');
  svg.classList.add('mb-plane');
  svg.innerHTML = `
    <g stroke="${INK}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round">
      <path d="M96 24 L124 10 L124 30 L100 38 Z" fill="#ffd166"/>
      <path d="M26 24 L96 22 Q116 24 116 36 Q114 46 96 46 L30 46 Q14 44 14 34 Q14 26 26 24 Z" fill="#ef476f"/>
      <path d="M40 24 Q52 8 76 10 L80 22 Z" fill="#fff"/>
      <path d="M22 30 L44 28 L44 40 L20 41 Z" fill="#9ad7ff"/>
      <rect x="40" y="46" width="44" height="7" rx="3" fill="#ffd166"/>
      <circle cx="46" cy="60" r="7" fill="#444"/>
      <circle cx="76" cy="60" r="7" fill="#444"/>
      <path d="M46 53 L46 58 M76 53 L76 58" fill="none"/>
      <rect x="6" y="28" width="10" height="12" rx="3" fill="#adb5bd"/>
    </g>
    <g class="mb-prop" stroke="${INK}" stroke-width="4" stroke-linecap="round"><path d="M4 14 L4 54" fill="none"/></g>`;
  return svg;
}

export class Banner {
  private readonly layer = document.createElement('div');

  constructor(host: HTMLElement = document.body) {
    this.layer.className = 'merge-banner';
    host.append(this.layer);
  }

  /** Flies one across, right to left, and calls `done` once it has gone. */
  fly(number: number | undefined, title: string, done: () => void, ms = 8500): void {
    const train = document.createElement('div');
    train.className = 'mb-train';
    const bob = document.createElement('div');
    bob.className = 'mb-bob';
    const rope = document.createElement('div');
    rope.className = 'mb-rope';
    const cloth = document.createElement('div');
    cloth.className = 'mb-cloth';
    const text = document.createElement('div');
    text.className = 'mb-text';
    text.textContent = bannerText(number, title);
    cloth.append(text);
    bob.append(plane(), rope, cloth);
    train.append(bob);
    this.layer.append(train);
    // Keep the whole waving cloth below the top HUD, including a question that grows to two lines.
    const position = () => {
      const bottoms = [...document.querySelectorAll<HTMLElement>('.topbar, .needs-you, .room-card')]
        .filter(el => !el.closest('.hidden, .hud-off') && getComputedStyle(el).visibility === 'visible')
        .map(el => el.getBoundingClientRect()).filter(r => r.width && r.height).map(r => r.bottom);
      this.layer.style.top = `${Math.max(50, ...bottoms) + 64}px`;
    };
    position();
    const lane = window.setInterval(position, 200);
    const width = train.getBoundingClientRect().width || 800;
    const run = train.animate([{ transform: `translateX(${innerWidth}px)` }, { transform: `translateX(${-width}px)` }], { duration: ms, easing: 'linear', fill: 'forwards' });
    run.onfinish = () => {
      clearInterval(lane);
      train.remove();
      done();
    };
  }
}

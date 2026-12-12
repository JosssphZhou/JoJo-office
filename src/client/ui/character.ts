import { tr, trf } from '../i18n';
import './character.css';
import * as THREE from 'three';
import { ToonOutline } from '../core/outline-effect';
import { HAIR_COLOR_NAMES, HAIR_COLORS, HAIR_STYLES, SKIN_TONES, randomLook, randomName, type Look } from '../../shared/avatar';
import { features } from '../core/features';
import { AVATAR_COLORS, saveProfile, store, type Profile } from '../state';
import { Person } from '../world/character';
import { crownIfKing } from '../world/character/person-king';
import { toonUnique } from '../world/toon';
import { h, openModal } from './dom';
import { icon, kbd, withIcon } from './kit';
import { FramePacer } from '../framerate';
import { RENDER_POLICY } from '../render-policy';

/** A turntable with your character on it, drawn with its own small renderer. */
class Preview {
  readonly person: Person;
  private renderer: THREE.WebGLRenderer;
  private effect: ToonOutline;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(28, 1, 0.1, 20);
  private raf = 0;
  private resize: ResizeObserver;
  private yaw = 0.5;
  private dragging = false;
  private lastDrag = -Infinity;
  private hopT = -1;

  constructor(
    private canvas: HTMLCanvasElement,
    p: Profile,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, RENDER_POLICY.pixelRatio));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.effect = new ToonOutline(this.renderer);
    this.effect.enabled = RENDER_POLICY.outlines;

    this.scene.add(new THREE.HemisphereLight('#fff5e6', '#c9a27a', 1.5));
    this.scene.add(new THREE.AmbientLight('#ffffff', 0.5));
    const sun = new THREE.DirectionalLight('#fff1d6', 2.2);
    sun.position.set(-3, 6, 5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(RENDER_POLICY.shadowSize, RENDER_POLICY.shadowSize);
    sun.shadow.bias = -0.0008;
    sun.shadow.normalBias = 0.02;
    Object.assign(sun.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2, near: 0.5, far: 20 });
    this.scene.add(sun);
    const rug = new THREE.Mesh(new THREE.CircleGeometry(0.9, 40), toonUnique('#ffd6a5'));
    rug.rotation.x = -Math.PI / 2;
    rug.receiveShadow = true;
    rug.material.userData.outlineParameters = { visible: false };
    this.scene.add(rug);

    this.person = new Person(p.name, p.color, p.look);
    this.person.showLabel(false);
    this.scene.add(this.person.root);
    this.camera.position.set(0, 1.35, 4.6);
    this.camera.lookAt(0, 0.95, 0);

    this.resize = new ResizeObserver(() => this.fit());
    this.resize.observe(canvas);
    this.fit();

    canvas.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      this.yaw += e.movementX * 0.012;
      this.lastDrag = performance.now();
    });
    const release = () => {
      this.dragging = false;
      this.lastDrag = performance.now();
    };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);

    let last = performance.now();
    const pacer = new FramePacer();
    const frame = (now: number) => {
      this.raf = requestAnimationFrame(frame);
      if (document.hidden || !pacer.due(now, pacer.interval(now, false, document.hasFocus(), this.dragging || this.hopT >= 0))) return;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      this.tick(dt, now / 1000);
    };
    this.raf = requestAnimationFrame(frame);
  }

  /** A little hop and wave, to show a change landed. */
  cheer() {
    this.hopT = 0;
    this.person.reach();
  }

  private fit() {
    const w = this.canvas.clientWidth;
    const hgt = this.canvas.clientHeight;
    if (!w || !hgt) return;
    this.renderer.setSize(w, hgt, false);
    this.camera.aspect = w / hgt;
    this.camera.updateProjectionMatrix();
  }

  private tick(dt: number, t: number) {
    // Left alone, the character sways from side to side so you see the hair from every angle.
    if (!this.dragging && performance.now() - this.lastDrag > 1500) {
      const want = Math.sin(t * 0.6) * 1.1;
      this.yaw += (want - this.yaw) * Math.min(1, dt * 1.5);
    }
    this.person.root.rotation.y = this.yaw;
    let y = 0;
    if (this.hopT >= 0) {
      this.hopT += dt * 3.2;
      y = Math.sin(Math.min(1, this.hopT) * Math.PI) * 0.18;
      if (this.hopT >= 1) this.hopT = -1;
    }
    this.person.root.position.y = y;
    this.person.update(dt, t, false, y > 0.01);
    this.renderer.clear();
    this.effect.render(this.scene, this.camera);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.resize.disconnect();
    this.scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose();
    });
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}

/**
 * The character select screen: your name, skin tone, hair and shirt, with a live preview.
 * `first` is the one you see when you join: closing it goes in as whoever's picked so far.
 */
export function openCharacter(first: boolean, onSave: (p: Profile) => void) {
  const pick: Profile = { ...store.profile, look: { ...store.profile.look } };
  const canvas = h('canvas', { 'aria-label': tr("Your character") }) as HTMLCanvasElement;
  const preview = new Preview(canvas, pick);

  // Leave the name blank (or skip this) and you go by the made-up one in the box; the dice deal another.
  // Guest is what you were before you picked one, so it isn't a name to keep.
  const input = h('input.ui-input', { type: 'text', maxlength: 24, value: pick.name === 'Guest' ? '' : pick.name, placeholder: randomName(), 'aria-label': tr("Your name") }) as HTMLInputElement;
  const reroll = h('button.ui-btn.icon', { type: 'button', title: tr("Random name"), 'aria-label': tr("Random name") }, icon('dices'));
  reroll.addEventListener('click', () => {
    let name = randomName();
    while (name === input.value || name === input.placeholder) name = randomName();
    input.value = input.placeholder = name;
    input.focus();
  });
  const typedName = () => input.value.trim().slice(0, 24) || input.placeholder;
  // Your account's name is the one everyone sees; only the look is yours to change here.
  const account = store.me.account;
  if (account) {
    input.value = account.name;
    input.readOnly = true;
    input.title = tr("Your account name");
  }

  const skinRow = h('div.ui-swatches', { role: 'radiogroup', 'aria-label': tr("Skin tone") });
  const styleRow = h('div.ui-seg', { role: 'radiogroup', 'aria-label': tr("Hair style") });
  const hairRow = h('div.ui-swatches', { role: 'radiogroup', 'aria-label': tr("Hair color") });
  const shirtRow = h('div.ui-swatches', { role: 'radiogroup', 'aria-label': tr("Shirt color") });
  // The king's robes, only for the one person this office crowns (AGENT_OFFICE_KING), who wears them unless they pick their own clothes.
  const outfitLabel = h('label.ui-label', {}, tr("Outfit"));
  const outfitRow = h('div.ui-seg', { role: 'radiogroup', 'aria-label': tr("Outfit") });

  const swatch = (color: string, label: string, on: boolean, choose: () => void) =>
    h('button.ui-swatch', { type: 'button', role: 'radio', 'aria-checked': String(on), style: `background:${color}`, class: on ? 'sel' : '', 'aria-label': label, title: label, onclick: choose });

  const change = (look: Partial<Look>, color?: string) => {
    Object.assign(pick.look, look);
    if (color) pick.color = color;
    preview.person.setLook(pick.look);
    crownIfKing(preview.person, typedName(), pick.look);
    preview.person.setColor(pick.color);
    preview.cheer();
    paint();
  };

  const paint = () => {
    const { skin, hair, style } = pick.look;
    skinRow.replaceChildren(...SKIN_TONES.map((c, i) => swatch(c, trf("Skin tone {0} of {1}", i + 1, SKIN_TONES.length), i === skin, () => change({ skin: i }))));
    styleRow.replaceChildren(
      ...HAIR_STYLES.map((name, i) =>
        h('button.ui-chip', { type: 'button', role: 'radio', 'aria-checked': String(i === style), class: i === style ? 'on' : '', onclick: () => change({ style: i }) }, tr(name)),
      ),
    );
    hairRow.replaceChildren(...HAIR_COLORS.map((c, i) => swatch(c, tr(HAIR_COLOR_NAMES[i]), i === hair, () => change({ hair: i }))));
    shirtRow.replaceChildren(...AVATAR_COLORS.map((c) => swatch(c, trf("Shirt {0}", c), c === pick.color, () => change({}, c))));
    const king = pick.look.outfit !== 'own';
    const choice = (label: string, on: boolean, outfit: Look['outfit']) =>
      h('button.ui-chip', { type: 'button', role: 'radio', 'aria-checked': String(on), class: on ? 'on' : '', onclick: () => change({ outfit }) }, label);
    outfitRow.replaceChildren(choice(tr("King"), king, 'king'), choice(tr("Own clothes"), !king, 'own'));
    outfitLabel.style.display = outfitRow.style.display = features.king && typedName() === features.king ? '' : 'none';
  };
  paint();
  crownIfKing(preview.person, typedName(), pick.look);
  // Typing the crowned name in brings the robes and their choice in; any other takes them away.
  input.addEventListener('input', () => {
    crownIfKing(preview.person, typedName(), pick.look);
    paint();
  });

  const surprise = h('button.ui-btn', { type: 'button', title: tr("Random look") }, ...withIcon('dices', tr("Surprise me")));
  surprise.addEventListener('click', () => change(randomLook(), AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)]));
  const save = h('button.ui-btn.primary', { type: 'submit' }, ...(first ? withIcon('door-open', tr("Enter the office")) : [tr("Save")]));
  const close = h('button.ui-btn.ghost.icon.ui-close.close', { type: 'button', 'aria-label': tr("Close"), title: tr("Close (Esc)") }, icon('close'));

  const form = h(
    'form.ui-window.charsel',
    { role: 'dialog', 'aria-label': tr("Pick your character") },
    h('header.ui-titlebar', {}, icon(first ? 'hand' : 'user-round', { size: 18 }), h('h2', {}, first ? tr("Pick your character") : tr("Your character")), kbd('esc'), close),
    h(
      'div.body.ui-body',
      {},
      h('div.charsel-stage', {}, canvas),
      h(
        'div.charsel-opts',
        {},
        h('label.ui-label', {}, tr("Your name")),
        account ? input : h('div.ui-field-row', {}, input, reroll),
        account ? h('p.ui-note.ui-problem', {}, icon('key-round', { size: 14 }), trf("Signed in as {0}", account.name)) : null,
        h('label.ui-label', {}, tr("Skin tone")),
        skinRow,
        h('label.ui-label', {}, tr("Hair")),
        styleRow,
        h('label.ui-label', {}, tr("Hair color")),
        hairRow,
        h('label.ui-label', {}, tr("Shirt")),
        shirtRow,
        outfitLabel,
        outfitRow,
      ),
    ),
    h('footer.ui-footer', {}, surprise, h('span.grow'), save),
  ) as HTMLFormElement;

  let done = false;
  const finish = (name: string) => {
    done = true;
    store.profile = { name, color: pick.color, look: { ...pick.look } };
    saveProfile(store.profile);
    modal.close();
    onSave(store.profile);
  };
  const modal = openModal(form, {
    // A stray click shouldn't skip the first one; ✕ and Esc still do.
    backdropCloses: !first,
    doing: tr("🪞 picking a new look"),
    onClose: () => {
      preview.dispose();
      // The office only lets you in with a character: skipping it goes in with this one, and the name in the box.
      if (first && !done) finish(typedName());
    },
  });
  close.addEventListener('click', () => modal.close());
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    finish(typedName());
  });
  if (!account) setTimeout(() => input.focus(), 30);
}

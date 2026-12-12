import { tr } from '../../i18n';
/**
 * The office TV: the screen someone on the floor is sharing, or its idle card while nobody is. What's
 * shared, and watching it full screen, is features/voice's. In the lobby it also plays the explainer
 * film when nobody is sharing (film.ts; what E does where is logic.ts).
 */
import * as THREE from 'three';
import type { Ctx } from '../../core/context';
import { aside, hintTitle, key, onE } from '../../core/hint';
import { SCENE, sceneFont, sceneText } from '../../world/scene-text';
import { wrapLines } from '../../world/scene-wrap';
import { installTvFilm } from './film';
import { couchAction, tvAction, type TvAction, type TvState } from './logic';

// The kinds of thing you can use that this defines (see InteractKinds in world/types.ts).
declare module '../../world/types' {
  interface InteractKinds {
    tv: true;
  }
}

export interface TvDeps {
  /** The screens shared on this floor, by who's sharing them (see features/voice). */
  shares(): [string, MediaStream][];
  /** Watches what's on the TV full screen, or shares your screen when nobody's sharing (see features/voice). */
  watch(): void;
}

export function installTv(ctx: Ctx, deps: TvDeps) {
  // TV
  const tvVideo = document.createElement('video');
  tvVideo.muted = true;
  tvVideo.playsInline = true;
  tvVideo.autoplay = true;
  const tvTexture = new THREE.VideoTexture(tvVideo);
  tvTexture.colorSpace = THREE.SRGBColorSpace;
  // The idle card: the TV's name, and under it what just happened when you used it (see notice).
  const idleCanvas = document.createElement('canvas');
  idleCanvas.width = 1280;
  idleCanvas.height = 720;
  const tvIdle = new THREE.CanvasTexture(idleCanvas);
  tvIdle.colorSpace = THREE.SRGBColorSpace;
  function drawIdle(line: string | null) {
    const g = idleCanvas.getContext('2d')!;
    g.fillStyle = SCENE.cocoa;
    g.fillRect(0, 0, 1280, 720);
    g.fillStyle = SCENE.surface;
    g.textAlign = 'center';
    g.font = sceneFont(700, 88);
    sceneText(g, tr("📺 Office TV"), 640, line ? 300 : 390);
    if (line) {
      g.font = sceneFont(600, 60);
      const { lines } = wrapLines((t) => g.measureText(t).width, line, 1100, 3);
      g.fillStyle = SCENE.sunken;
      lines.forEach((l, i) => sceneText(g, l, 640, 430 + i * 80));
    }
    tvIdle.needsUpdate = true;
  }
  drawIdle(null);
  const tvMat = ctx.office.tvScreen.material as THREE.MeshBasicMaterial;
  tvMat.color.set('#ffffff');
  tvMat.map = tvIdle;
  tvMat.toneMapped = false;
  const film = installTvFilm(ctx, ctx.office.tvScreen);
  const state = (): TvState => ({ sharing: deps.shares().length > 0, films: film.here(), film: film.ready(), playing: film.playing() });
  /** Does what E is for: watch the share (or share yours), or the film. */
  const run = (action: TvAction) => (action === 'play-film' ? film.play() : action === 'watch-film' ? film.watch() : deps.watch());
  const AT_TV: Record<TvAction, string> = { 'watch-share': tr("Watch full screen"), 'play-film': tr("Play the explainer video"), 'watch-film': tr("Watch full screen with sound"), share: tr("Share your screen") };
  /** Sat on the couch facing the TV: E there goes straight to full screen, looking at the TV or not. */
  const onCouch = () => !!ctx.player.seat && !!ctx.plan().seatingById.get(ctx.player.seat.seatId)?.tv;
  const actionNow = () => (onCouch() ? couchAction : tvAction)(state());
  ctx.interactions.define('tv', {
    reach: 10,
    hint: () => {
      const { action, noFilm } = actionNow();
      return { k: `${action}|${noFilm}`, parts: [hintTitle(tr("📺 Office TV")), noFilm ? aside(tr("No explainer video yet")) : '', key('E', AT_TV[action])] };
    },
    use: onE(() => run(actionNow().action)),
  });
  const ON_COUCH: Record<TvAction, string> = { ...AT_TV, 'watch-share': tr("Watch the TV") };
  /** On the couch facing the TV (features/seating): what E does there, in a word for the hint bar, and doing it. */
  function couch(): { label: string; run(): void } {
    const { action } = couchAction(state());
    return { label: ON_COUCH[action], run: () => run(action) };
  }

  let tvStream: MediaStream | null = null;
  /** Puts `stream` up on the TV, or the idle card when there's none. A shared screen wins the TV over the film. */
  function show(stream: MediaStream | null) {
    if (stream !== tvStream) {
      tvStream = stream;
      tvVideo.srcObject = stream;
      if (stream) void tvVideo.play().catch(() => {});
      tvMat.map = stream ? tvTexture : tvIdle;
      tvMat.needsUpdate = true;
    }
    film.hold(!!stream);
  }

  let noticeTimer: ReturnType<typeof setTimeout> | undefined;
  /** Says `line` on the idle card for `ms` (until the next notice when it's 0), or clears it with null. */
  function notice(line: string | null, ms = 8000) {
    clearTimeout(noticeTimer);
    drawIdle(line);
    if (line && ms) noticeTimer = setTimeout(() => drawIdle(null), ms);
  }

  return { show, notice, couch };
}

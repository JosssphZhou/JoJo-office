import type { PingKind } from '../../../shared/ping';
import type { AudioCore } from '../../sound/core';

// ---- Pings ---------------------------------------------------------------------------------------
// Each ping has a short sound of its own, made here, so there are no sound files to ship; or, when the
// office has the original files (see kinds.ts), that file. Not placed in the room: you
// hear a ping the same wherever it is. Through the alerts bus, so the office's volume turns it down too.

type Note = [freq: number, at: number, len: number, type?: OscillatorType, glide?: number, level?: number];

/** The notes of each ping: what it starts at (Hz), when (s), how long, the wave, where it slides to, how loud. */
const NOTES: Readonly<Record<PingKind, readonly Note[]>> = {
  // Two notes down, a warning.
  danger: [[988, 0, 0.13, 'square', 0, 0.16], [740, 0.14, 0.2, 'square', 0, 0.16]],
  // Up a chord, quickly: forward.
  push: [[523, 0, 0.09, 'triangle'], [659, 0.07, 0.09, 'triangle'], [784, 0.14, 0.09, 'triangle'], [1047, 0.21, 0.22, 'triangle']],
  // A whoosh up, then two light notes.
  onmyway: [[300, 0, 0.18, 'sine', 900, 0.22], [880, 0.16, 0.1, 'triangle'], [1175, 0.25, 0.2, 'triangle']],
  // Blades clashing: see the noise below, over a low hit.
  allin: [[110, 0, 0.3, 'sawtooth', 55, 0.25], [1568, 0.02, 0.35, 'square', 1480, 0.08], [2093, 0.02, 0.3, 'square', 1976, 0.06]],
  // Three quick calls up: come here.
  assist: [[587, 0, 0.08, 'triangle'], [784, 0.1, 0.08, 'triangle'], [988, 0.2, 0.24, 'triangle']],
  // A soft bell, twice.
  vision: [[1319, 0, 0.35, 'sine', 0, 0.28], [1760, 0.12, 0.4, 'sine', 0, 0.2]],
  // A question: low, then sliding up.
  missing: [[440, 0, 0.12, 'triangle'], [523, 0.13, 0.26, 'triangle', 784]],
  // A low buzz going down.
  enemyvision: [[330, 0, 0.32, 'sawtooth', 165, 0.18], [660, 0, 0.18, 'square', 330, 0.06]],
};

/** Plays ping sounds, made or (the original ones) from a file. */
export class PingSound {
  private readonly samples = new Map<string, Promise<AudioBuffer | null>>();
  private noise: AudioBuffer | null = null;

  constructor(private readonly a: AudioCore) {}

  /** `kind`'s sound at `volume` (0–1), or the file at `url` instead, made if it won't load. */
  play(kind: PingKind, volume: number, url?: string) {
    const ctx = this.start(volume);
    if (!ctx) return;
    this.a.count(`ping.${kind}`);
    if (url) {
      void this.sample(ctx, url).then((buf) => (buf ? this.playBuffer(ctx, buf, volume) : this.made(ctx, kind, volume)));
      return;
    }
    this.made(ctx, kind, volume);
  }

  /** The wheel moving onto another slice: a soft tick, or the original one (`url`). */
  tick(volume: number, url?: string) {
    const ctx = this.start(volume);
    if (!ctx) return;
    if (url) {
      void this.sample(ctx, url).then((buf) => buf && this.playBuffer(ctx, buf, volume * 0.5));
      return;
    }
    const t0 = ctx.currentTime + 0.005;
    this.tone(ctx, [2400, 0, 0.03, 'sine', 1800, 0.12], t0, volume);
  }

  private start(volume: number): AudioContext | null {
    if (volume <= 0) return null;
    this.a.unlock();
    const ctx = this.a.ctx;
    if (!ctx) return null;
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  }

  private made(ctx: AudioContext, kind: PingKind, volume: number) {
    const t0 = ctx.currentTime + 0.01;
    for (const n of NOTES[kind]) this.tone(ctx, n, t0, volume);
    if (kind === 'allin') this.clash(ctx, t0, volume);
  }

  private tone(ctx: AudioContext, [freq, at, len, type = 'triangle', glide = 0, level = 0.3]: Note, t0: number, volume: number) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    const start = t0 + at;
    o.frequency.setValueAtTime(freq, start);
    if (glide) o.frequency.exponentialRampToValueAtTime(glide, start + len);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(level * volume, start + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, start + len);
    o.connect(g).connect(this.a.alerts);
    o.start(start);
    o.stop(start + len + 0.05);
  }

  /** A bright burst of noise: steel on steel. */
  private clash(ctx: AudioContext, t0: number, volume: number) {
    if (!this.noise) {
      const len = Math.floor(ctx.sampleRate * 0.4);
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 4200;
    band.Q.value = 3;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.5 * volume, t0 + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.35);
    src.connect(band).connect(g).connect(this.a.alerts);
    src.start(t0);
    src.stop(t0 + 0.4);
  }

  private sample(ctx: AudioContext, url: string): Promise<AudioBuffer | null> {
    let p = this.samples.get(url);
    if (!p) {
      p = fetch(url)
        .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error(String(res.status)))))
        .then((data) => ctx.decodeAudioData(data))
        .catch(() => null);
      this.samples.set(url, p);
    }
    return p;
  }

  private playBuffer(ctx: AudioContext, buffer: AudioBuffer, volume: number) {
    const src = ctx.createBufferSource();
    const g = ctx.createGain();
    src.buffer = buffer;
    g.gain.value = volume;
    src.connect(g).connect(this.a.alerts);
    src.start();
  }
}

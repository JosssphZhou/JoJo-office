import type { AudioCore } from '../../sound/core';
import wagUrl from './audio/tail-wag.mp3?url';
import barkUrl from './audio/soft-bark.mp3?url';

// Small, local CC0 recordings; edits and source licenses are in audio/SOURCES.md.
// Fetch ahead of the first pat, then decode once per context (never on every broadcast).
const encoded = [wagUrl, barkUrl].map(url => fetch(url)
  .then(res => res.ok ? res.arrayBuffer() : Promise.reject(new Error(String(res.status))))
  .catch(() => null));
const decoded = new WeakMap<AudioContext, Promise<(AudioBuffer | null)[]>>();

/** Decode when office audio unlocks, so the first pat starts with its animation too. */
export function prepareDogAudio(ctx: AudioContext) {
  let samples = decoded.get(ctx);
  if (!samples) {
    samples = Promise.all(encoded.map(async data => {
      const bytes = await data;
      return bytes ? ctx.decodeAudioData(bytes.slice(0)).catch(() => null) : null;
    }));
    decoded.set(ctx, samples);
  }
  return samples;
}

/** A few quiet, recorded woofs from where the dog is. */
export function bark(a: AudioCore, x: number, z: number, times: number) {
  play(a, x, z, 1, times);
}

/** Legacy name kept for all breeds: a soft swish and three tail thumps, never a yelp. */
export function yip(a: AudioCore, x: number, z: number) {
  play(a, x, z, 0, 1);
}

function play(a: AudioCore, x: number, z: number, kind: 0 | 1, times: number) {
  const ctx = a.ctx;
  if (!ctx || times < 1) return;
  const samples = prepareDogAudio(ctx);
  const requested = ctx.currentTime;
  void samples.then(buffers => {
    const buffer = buffers[kind];
    // A failed/slow download stays quiet; don't play an old pat after the dog has moved away.
    if (!buffer || ctx.state !== 'running' || document.hidden || ctx.currentTime - requested > 0.2) return;
    a.count(kind === 0 ? 'yip' : 'bark');
    const out = a.panner({ x, y: 0.5, z }, 1.5, 1);
    const low = ctx.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.value = 1800;
    low.Q.value = 0.5;
    const gain = ctx.createGain();
    gain.gain.value = kind === 0 ? 0.6 : 0.65;
    low.connect(gain).connect(out).connect(a.ambience);
    let left = times;
    for (let i = 0; i < times; i++) {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(low);
      src.onended = () => {
        src.disconnect();
        if (--left === 0) { low.disconnect(); gain.disconnect(); out.disconnect(); }
      };
      src.start(ctx.currentTime + i * 0.36);
    }
  });
}

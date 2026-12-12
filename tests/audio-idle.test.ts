import test from 'node:test';
import assert from 'node:assert/strict';
import { AudioCore } from '../src/client/sound/core';
import { Jukebox } from '../src/client/features/jukebox/sound';

// A graph probe: zero gain still pulls its upstream audio nodes. A disconnected
// branch cannot reach the device. Exercise the production volume/visibility APIs.
class Node {
  edges = new Set<Node>();
  gain = { value: 1, setTargetAtTime: (v: number) => { this.gain.value = v; } };
  positionX = { value: 0 };
  positionY = { value: 0 };
  positionZ = { value: 0 };
  frequency = { value: 0 };
  Q = { value: 0 };
  fftSize = 2048;
  connect(dest: Node) { this.edges.add(dest); return dest; }
  disconnect(dest?: Node) { if (dest) this.edges.delete(dest); else this.edges.clear(); }
  reaches(dest: Node, seen = new Set<Node>()): boolean {
    if (this === dest) return true;
    if (seen.has(this)) return false;
    seen.add(this);
    return [...this.edges].some(n => n.reaches(dest, seen));
  }
}
class Context {
  destination = new Node();
  currentTime = 0;
  state = 'running';
  sampleRate = 100;
  createGain() { return new Node(); }
  createDynamicsCompressor() { return Object.assign(new Node(), { threshold: {}, knee: {}, ratio: {}, attack: {}, release: {} }); }
  createAnalyser() { return new Node(); }
  createBiquadFilter() { return new Node(); }
  createPanner() { return new Node(); }
  createBuffer(channels: number, length: number) { const data = Array.from({ length: channels }, () => new Float32Array(length)); return { getChannelData: (ch: number) => data[ch] }; }
  resume() { this.state = 'running'; return Promise.resolve(); }
}

test('silent office branches stop reaching the device; background alerts and unmuting survive', () => {
  const saved = { window: globalThis.window, document: globalThis.document, AudioContext: globalThis.AudioContext };
  const doc = { hidden: false, addEventListener() {} };
  Object.assign(globalThis, { window: { addEventListener() {} }, document: doc, AudioContext: Context });
  try {
    const a = new AudioCore({ start() { a.applyVolume(); a.applyVisibility(); a.applyOutdoors(); }, touched() {} });
    a.unlock();
    const device = a.ctx!.destination as unknown as Node;
    const ambience = a.ambience as unknown as Node;
    const alerts = a.alerts as unknown as Node;
    assert.ok(ambience.reaches(device));
    a.setVolume(0.7, true);
    assert.equal(ambience.reaches(device), false, 'mute must stop DSP, not merely set zero gain');
    a.unlock();
    assert.equal(alerts.reaches(device), false, 'a click while muted must not reconnect sound');
    a.setVolume(0, false);
    assert.equal(alerts.reaches(device), false, 'zero volume has the same idle policy');
    a.setVolume(0.7, false);
    assert.ok(alerts.reaches(device));
    doc.hidden = true; a.applyVisibility();
    assert.equal(ambience.reaches(device), false, 'a hidden office must stop ambient DSP');
    assert.ok(alerts.reaches(device), 'background worker notifications remain audible');
    doc.hidden = false; a.applyVisibility(); a.applyVisibility();
    assert.ok(ambience.reaches(device));
    assert.equal((a.outside as unknown as Node).reaches(device), false, 'indoor listeners do not process rooftop wind');
    a.setOutdoors(true);
    assert.equal((a.indoors as unknown as Node).reaches(device), false);
    assert.ok((a.outside as unknown as Node).reaches(device));

    const music = new Jukebox(a, () => {});
    music.connect(a.ctx!); music.applyMusicVolume();
    const bus = music.musicBus as unknown as Node;
    assert.ok(bus.reaches(device));
    music.setMusicVolume(0.5, true);
    assert.equal(bus.reaches(device), false, 'muted jukebox and DJ stop audio processing');
    assert.equal(bus.edges.size, 0, 'the analyser must also stop pulling muted music');
    music.setMusicVolume(0, false);
    assert.equal(bus.reaches(device), false);
    music.setMusicVolume(0.5, false);
    assert.ok(bus.reaches(device));
    assert.equal(ambience.reaches(device), true, 'music mute does not mute office sounds');
  } finally { Object.assign(globalThis, saved); }
});

import workletUrl from './capture-worklet.js?url';

const encode = (samples: ArrayLike<number>) => {
  const bytes = new Uint8Array(samples.length * 2), view = new DataView(bytes.buffer);
  for (let i = 0; i < samples.length; i++) view.setInt16(i * 2, Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), true);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
};

/** Pause-delimited utterances, with a small pre-roll; oversized speech is discarded as a whole. Also, every half second,
 * the last two seconds as a window (`onWindow`), for hearing a name: a call in a real room is often not cut out cleanly
 * by pauses (a fan, music, a keyboard, the second syllable falling under the level), while the keyword model finds it
 * in a plain window. Half a second is how long a call can wait before it goes; a second felt slow. */
export async function captureBuli(onPhrase: (pcm: string) => void, onSpeech: () => void, onWindow?: (pcm: string) => void) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, sampleRate: 16000, echoCancellation: false, noiseSuppression: false, autoGainControl: false }, video: false });
  let audio: AudioContext | undefined;
  let node: AudioWorkletNode | undefined;
  let stopped = false;
  let tap: ((frame: Float32Array) => void) | undefined;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    stream.getTracks().forEach(t => t.stop());
    if (node) { node.port.onmessage = null; node.disconnect(); }
    void audio?.close();
  };
  try {
    audio = new AudioContext({ sampleRate: 16000 });
    await audio.audioWorklet.addModule(workletUrl);
    node = new AudioWorkletNode(audio, 'buli-capture', { numberOfInputs: 1, numberOfOutputs: 0 });
    audio.createMediaStreamSource(stream).connect(node);
    // A recording sink has no speaker connection. Silent speaker outputs are throttled by Chromium
    // after 30 seconds, dropping capture samples even while the microphone is still live.
    await audio.resume();
    let quiet = 30, speech = false, threshold = .012;
    let frames: Float32Array[] = [], before: Float32Array[] = [];
    const levels: number[] = [];
    const recent: Float32Array[] = [];
    let sinceWindow = 0;
    node.port.onmessage = ({ data: frame }: MessageEvent<Float32Array>) => {
      if (stopped) return;
      tap?.(frame);
      let energy = 0;
      for (const sample of frame) energy += sample * sample;
      const level = Math.sqrt(energy / frame.length);
      levels.push(level); if (levels.length > 100) levels.shift();
      recent.push(frame); if (recent.length > 100) recent.shift();
      // Silence is not sent: a window goes only when its newest half second had any sound at all.
      if (onWindow && ++sinceWindow >= 25 && recent.length === 100) {
        sinceWindow = 0;
        if (levels.slice(-25).some(l => l >= .006)) onWindow(encode(recent.flatMap(f => Array.from(f))));
      }
      if (!speech) {
        // Music or a fan never drops below a fixed level, so "quiet" is measured against the last two seconds:
        // loud means well above the usual level and above its usual peaks, never below the old fixed floor.
        const sorted = [...levels].sort((a, b) => a - b);
        threshold = Math.max(.012, sorted[Math.floor(sorted.length * .3)] * 3, sorted[Math.floor(sorted.length * .98)] * 1.1);
        if (level < threshold) { quiet++; before.push(frame); if (before.length > 5) before.shift(); return; }
        const pause = quiet >= 23 && levels.length >= 50; // At least 460 ms before the utterance.
        quiet = 0;
        if (!pause) { before = []; return; }
        speech = true; frames = [...before]; before = [];
      }
      // The level an utterance started against holds until it ends, so a long sentence is not cut short.
      if (level >= threshold) { quiet = 0; onSpeech(); } else quiet++;
      frames.push(frame);
      // Too long to be a phrase: drop it and listen again, so endless sound cannot hold the cutter forever.
      if (frames.length > 750) { speech = false; quiet = 0; frames = []; before = []; return; }
      if (quiet < 33) return; // 660 ms after it ends; retain only 100 ms of that silence.
      speech = false;
      const samples = frames.slice(0, -28).flatMap(f => Array.from(f));
      if (samples.length >= 2400) onPhrase(encode(samples));
      frames = []; before = [];
    };
    /** Forgets the sentence being cut, and waits for a fresh pause: the call that just woke Buli is not its first message. */
    const restart = () => { speech = false; quiet = 0; frames = []; before = []; };
    /** Every 20 ms frame as it comes, for a conversation streamed elsewhere (buli-live); undefined stops it. */
    const listen = (fn: typeof tap) => { tap = fn; };
    return { stop, restart, listen };
  } catch (error) { stop(); throw error; }
}

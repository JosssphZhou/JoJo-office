// 16 kHz mono PCM frames. Runs off the UI thread; no audio is played.
class BuliCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.phase = 0;
    this.frame = [];
    this.sum = 0;
    this.count = 0;
  }
  process(inputs) {
    const input = inputs[0]?.[0];
    if (!input) return true;
    for (const sample of input) {
      this.sum += sample;
      this.count++;
      this.phase += 16000;
      if (this.phase >= sampleRate) {
        this.phase -= sampleRate;
        this.frame.push(this.sum / this.count);
        this.sum = 0;
        this.count = 0;
        if (this.frame.length === 320) {
          const pcm = new Float32Array(this.frame);
          this.port.postMessage(pcm, [pcm.buffer]);
          this.frame = [];
        }
      }
    }
    return true;
  }
}
registerProcessor('buli-capture', BuliCapture);

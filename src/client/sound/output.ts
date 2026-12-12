/** A silent gain still pulls its upstream DSP graph. Disconnect inaudible
 * branches, keeping the audio clock and other outputs (worker alerts) running. */
export class AudioOutput {
  private connected = false;

  constructor(private readonly source: GainNode, private readonly destinations: AudioNode[]) {}

  setGain(gain: number, now: number, fade: number) {
    const audible = gain > 0;
    if (audible !== this.connected) {
      for (const destination of this.destinations) {
        if (audible) this.source.connect(destination);
        else this.source.disconnect(destination);
      }
      this.connected = audible;
    }
    this.source.gain.setTargetAtTime(gain, now, fade);
  }
}

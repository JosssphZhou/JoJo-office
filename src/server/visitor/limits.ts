// The visitor office is open to anyone with the link, so what one browser may send is bounded: a
// burst, then a steady rate. Walking and driving send a few dozen messages a second
// between them; a page sending far more than that is dropped, and one that keeps at it is shown out.

/** How many messages a connection may send at once, and then every second. */
const BURST = 240;
const PER_SECOND = 90;
/** A connection that has had this many messages dropped is closed. */
const FLOOD = 3000;

export class Bucket {
  private tokens = BURST;
  private at: number;
  private dropped = 0;

  constructor(now = Date.now()) {
    this.at = now;
  }

  /** Whether one more message may go through now. */
  take(now = Date.now()): boolean {
    this.tokens = Math.min(BURST, this.tokens + ((now - this.at) / 1000) * PER_SECOND);
    this.at = now;
    if (this.tokens < 1) {
      this.dropped++;
      return false;
    }
    this.tokens--;
    return true;
  }

  /** It has kept sending long after being told no. */
  get flooding(): boolean {
    return this.dropped > FLOOD;
  }
}

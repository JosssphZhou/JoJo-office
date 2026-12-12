import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Recognition } from '../../shared/buli-voice.js';

/** One model process per office. No queue of recordings and no unbounded output. */
export class LocalRecognizer {
  private child?: ChildProcessWithoutNullStreams;
  private pending?: { resolve(value: unknown): void; reject(error: Error): void };
  private idle?: NodeJS.Timeout;
  private ready = false;
  private busy = false;
  private heard?: () => void;

  async open(): Promise<void> {
    if (this.ready) return this.touch();
    if (this.child) throw new Error('busy');
    const root = process.env.AGENT_OFFICE_BULI_VOICE_HOME || path.join(os.homedir(), '.local/share/agent-office/buli-voice');
    const python = process.env.AGENT_OFFICE_BULI_VOICE_PYTHON || path.join(root, 'venv/bin/python');
    const child = spawn(python, [fileURLToPath(new URL('./recognizer.py', import.meta.url)), root], { detached: true, stdio: ['pipe', 'pipe', 'pipe'] });
    this.child = child;
    child.stderr.resume(); // Native diagnostics may contain audio-derived text; never log it.
    child.stdin.on('error', () => this.stop());
    const lines = createInterface({ input: child.stdout });
    lines.on('line', line => {
      if (line.length > 8192) return this.stop();
      let value: unknown;
      try { value = JSON.parse(line); } catch { value = undefined; }
      // The keyword model's hit comes first, ahead of the slower check of the whole call.
      if ((value as { heard?: unknown } | undefined)?.heard === true) return this.heard?.();
      const waiter = this.pending;
      this.pending = undefined;
      if (value === undefined) waiter?.reject(new Error('invalid result')); else waiter?.resolve(value);
    });
    child.on('error', () => { if (this.child === child) this.stop(); });
    child.on('close', () => { if (this.child === child) this.stop(); });
    try {
      const answer = await this.wait(20_000) as { ready?: boolean };
      if (!answer.ready) throw new Error('unavailable');
      this.ready = true;
      this.touch();
    } catch (error) { this.stop(); throw error; }
  }

  /** `heard` runs as soon as the keyword model finds the name, before the result: the call is then still being checked. */
  async recognize(pcm: string, wake: boolean, heard?: () => void): Promise<Recognition> {
    if (!this.ready || !this.child || this.busy) throw new Error('busy');
    this.busy = true;
    this.heard = heard;
    this.touch();
    try {
      const reply = this.wait(20_000);
      this.child.stdin.write(JSON.stringify({ pcm, wake }) + '\n');
      const r = await reply as Recognition;
      if (typeof r.text !== 'string' || typeof r.keyword !== 'boolean' || !Number.isFinite(r.seconds)) throw new Error('invalid result');
      return r;
    } finally { this.busy = false; this.heard = undefined; this.touch(); }
  }

  stop() {
    const child = this.child;
    this.child = undefined;
    this.ready = false;
    clearTimeout(this.idle);
    this.pending?.reject(new Error('unavailable'));
    this.pending = undefined;
    if (child?.pid) { try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); } }
  }

  private touch() {
    clearTimeout(this.idle);
    // Stop even if a browser vanishes without sending close.
    this.idle = setTimeout(() => this.stop(), 30_000);
    this.idle.unref();
  }
  private wait(ms: number): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.stop(); reject(new Error('timeout')); }, ms);
      this.pending = { resolve(value) { clearTimeout(timer); resolve(value); }, reject(error) { clearTimeout(timer); reject(error); } };
    });
  }
}

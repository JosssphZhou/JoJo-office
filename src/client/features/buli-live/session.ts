// One Gemini Live conversation over the page's own socket to Google, opened with a one-use token from the office.
// Everything about the session (model, what Buli is, its one action) is locked in the token, so the page
// sends an empty setup. Microphone audio goes in 100 ms blocks; both sides' words come back as text. The model only
// answers in sound (it refuses a text-only answer), so Buli's voice arrives too and is never played.
import { BULI_LIVE_IN_RATE, BULI_LIVE_SOCKET, BULI_RUN_TO_BOSS } from '../../../shared/buli-live';

export interface LiveHandlers {
  /** What the boss has said so far in this turn. */
  heard(text: string): void;
  /** What Buli has said so far in this turn. */
  said(text: string): void;
  /** The model asked for Buli to run over; resolves to whether it did. */
  come(): Promise<boolean>;
  /** Anything at all came back: the conversation is not idle. */
  active(): void;
  /** Google closed the session, or it broke, without the page asking. */
  ended(): void;
}

export interface LiveSession {
  /** A frame of 16 kHz mono audio from the microphone, in [-1, 1]. */
  push(frame: Float32Array): void;
  close(): void;
}

/** How long the socket and setup may take before the page gives up and talks the old way (ms). */
const SETUP_MS = 6000;
/** Samples per block sent: 100 ms. */
const BLOCK = BULI_LIVE_IN_RATE / 10;

type ServerMessage = {
  setupComplete?: unknown;
  toolCall?: { functionCalls?: { id?: string; name?: string }[] };
  serverContent?: {
    inputTranscription?: { text?: unknown };
    outputTranscription?: { text?: unknown };
    turnComplete?: boolean;
  };
};

const base64 = (block: Int16Array) => {
  const bytes = new Uint8Array(block.buffer, block.byteOffset, block.byteLength);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
};

export function openLiveSession(token: string, h: LiveHandlers): Promise<LiveSession> {
  const socket = new WebSocket(`${BULI_LIVE_SOCKET}?access_token=${encodeURIComponent(token)}`);
  let closed = false, ready = false;
  let heard = '', said = '';
  let block = new Int16Array(BLOCK), filled = 0;

  const send = (message: unknown) => { if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message)); };
  const session: LiveSession = {
    push(frame) {
      if (!ready || closed) return;
      for (const sample of frame) {
        block[filled++] = Math.round(Math.max(-1, Math.min(1, sample)) * 32767);
        if (filled < BLOCK) continue;
        send({ realtimeInput: { audio: { data: base64(block), mimeType: `audio/pcm;rate=${BULI_LIVE_IN_RATE}` } } });
        block = new Int16Array(BLOCK); filled = 0;
      }
    },
    close() {
      if (closed) return;
      closed = true;
      socket.close();
    },
  };

  async function call(calls: NonNullable<ServerMessage['toolCall']>['functionCalls'] = []) {
    const functionResponses = [];
    for (const f of calls) {
      const ran = f.name === BULI_RUN_TO_BOSS && await h.come().catch(() => false);
      functionResponses.push({ id: f.id, name: f.name, response: { result: ran ? '跑到老板面前了' : '没跑过去' } });
    }
    if (!closed) send({ toolResponse: { functionResponses } });
  }

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { session.close(); reject(new Error('timeout')); }, SETUP_MS);
    socket.onopen = () => send({ setup: {} });
    socket.onmessage = async ({ data }) => {
      let m: ServerMessage;
      try { m = JSON.parse(typeof data === 'string' ? data : await (data as Blob).text()); } catch { return; }
      if (closed) return;
      if (m.setupComplete !== undefined) { ready = true; clearTimeout(timer); resolve(session); return; }
      h.active();
      if (m.toolCall) void call(m.toolCall.functionCalls);
      const c = m.serverContent;
      if (!c) return;
      if (typeof c.inputTranscription?.text === 'string') h.heard(heard += c.inputTranscription.text);
      if (typeof c.outputTranscription?.text === 'string') h.said(said += c.outputTranscription.text);
      if (c.turnComplete) { heard = ''; said = ''; }
    };
    socket.onclose = () => {
      clearTimeout(timer);
      const ours = closed;
      session.close();
      if (!ready) reject(new Error('closed'));
      else if (!ours) h.ended();
    };
  });
}

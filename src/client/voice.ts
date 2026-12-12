import { updatePeerIce, type RoomVoiceConfig } from './features/room/voice-ice';
import { tr, trf } from './i18n';
import type { Net } from './net';
import { store } from './state';

interface Conn {
  pc: RTCPeerConnection;
  polite: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
  audio: HTMLAudioElement;
  audioStream?: MediaStream;
  screen?: MediaStream;
  micSender?: RTCRtpSender;
  screenSender?: RTCRtpSender;
  level: number;
  analyser?: AnalyserNode;
}

type Signal = { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit | null };

/** How you talk, as Settings has it (see state/persist.ts): the talk key or an open mic, which microphone, and the open mic's gate. */
export interface MicConfig {
  pushToTalk: boolean;
  /** A device id, or '' for the browser's own choice. */
  device: string;
  /** 0–1: how loud you have to be before an open mic sends you. */
  gate: number;
}

/** Why the browser gave no microphone: you (or its settings) said no, there is none, or the page isn't a secure one. */
export type MicProblem = 'denied' | 'missing' | 'insecure';

/** Why sharing your screen didn't start, in words for the TV and a toast. `quiet`: you closed the picker yourself, so no warning. */
export interface ShareFailure {
  text: string;
  quiet?: boolean;
}

/** What a refused getDisplayMedia means, so it never comes back as nothing (see startShare). */
export function shareFailure(err: Error): ShareFailure {
  const desktop = /Electron\//.test(navigator.userAgent);
  // The desktop client's own chooser, cancelled: Electron rejects the request it answered with null as an AbortError.
  if (err.name === 'AbortError' && desktop && window.officeScreenCapture) return { text: tr("Screen not shared"), quiet: true };
  if (err.name !== 'NotAllowedError') return { text: trf("Could not share: {0}", err.message) };
  // The desktop client from before it could share screens (desktop/display-media.mjs) refuses every request on the spot, and has no bridge.
  if (desktop && !window.officeScreenCapture) return { text: tr("This desktop client can't share screens") };
  // Chromium says "by system" when the OS hasn't let the browser record the screen.
  if (/system/i.test(err.message)) return { text: tr("Screen recording permission needed") };
  return { text: tr("Screen not shared"), quiet: true };
}

/** How loud the mic has to be (as sampleLevels measures it, 0–1) for an open mic to send it, for a gate setting from 0 to 1. */
export const gateLevel = (gate: number): number => 0.008 + Math.max(0, Math.min(1, gate)) ** 2 * 0.2;
/** How long an open mic stays open after the last sound over the gate (ms), so the gaps between words aren't cut. */
const GATE_HOLD_MS = 500;

/**
 * Mesh WebRTC for voice + screen share. Signaling rides the office WebSocket.
 * Uses the "perfect negotiation" pattern so either side can add tracks at any time.
 */
export class Voice {
  readonly conns = new Map<string, Conn>();
  /** The microphone as the browser gives it: always on, and what the levels are read from. */
  private mic: MediaStream | null = null;
  /** A copy of its track, which is what the others get: switched on only while you're heard (the talk key held, or a sound over the gate). */
  private sent: MediaStream | null = null;
  private config: MicConfig = { pushToTalk: true, device: '', gate: 0.3 };
  private screen: MediaStream | null = null;
  private roomGeneration = '';
  private roomPeers = new Set<string>();
  private roomVoiceDisabled = new Set<string>();
  private audioCtx: AudioContext | null = null;
  private localAnalyser: AnalyserNode | null = null;
  private listeners = new Set<() => void>();
  private failListeners = new Set<(peerId: string) => void>();
  /** Asking for the mic, so a second join waits for the first instead of asking again. */
  private joining: Promise<string | null> | null = null;
  /** The talk key is held down. */
  private talking = false;
  /** An open mic hears something over its gate, or did a moment ago. */
  private gateOpen = false;
  private gateUntil = 0;
  /** What everyone was last told about your being muted. */
  private saidMuted = true;
  /** Your microphone is switched off (M, or the mute button): nothing is sent, whatever key is held. */
  micOff = false;
  /** How loud you are to the others right now: 0 while nothing is sent. */
  localLevel = 0;
  /** How loud the microphone is, sent or not: the meter in Settings. */
  micLevel = 0;
  /** Why the last try for the microphone failed, until one works. */
  micProblem: MicProblem | null = null;

  constructor(private net: Net) {
    // Often enough for mouths to keep up with syllables.
    setInterval(() => this.sampleLevels(), 40);
  }

  get inVoice() {
    return !!this.mic;
  }

  /** What the others see by your name: muted while your mic is off, and with push to talk, whenever the key isn't held. */
  get muted(): boolean {
    return this.micOff || (this.config.pushToTalk && !this.talking);
  }

  /** Whether your voice is going out right now. */
  private get sending(): boolean {
    return !!this.sent && !this.micOff && (this.config.pushToTalk ? this.talking : this.gateOpen);
  }

  /** Switches the sent copy on or off to match, and tells everyone when your being muted changed. */
  private apply() {
    for (const t of this.sent?.getAudioTracks() ?? []) t.enabled = this.sending;
    if (this.mic && this.muted !== this.saidMuted) this.changed();
  }

  get sharing() {
    return !!this.screen;
  }

  get localScreen() {
    return this.screen;
  }

  /** `fn` hears whenever something about voice changes; what comes back stops it hearing. */
  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** A peer's call couldn't connect at all: neither direct nor through a TURN relay. */
  onFailed(fn: (peerId: string) => void) {
    this.failListeners.add(fn);
  }

  private changed() {
    this.saidMuted = this.muted;
    this.listeners.forEach((fn) => fn());
    this.net.send({ t: 'voice', voice: this.inVoice, muted: this.muted, sharing: this.sharing });
  }

  /** Takes up what Settings says about how you talk. In voice, a different microphone is switched to. */
  configure(config: MicConfig) {
    const device = config.device !== this.config.device;
    this.config = { ...config };
    if (!this.mic) return;
    if (!config.pushToTalk) this.talking = false;
    this.apply();
    this.listeners.forEach((fn) => fn());
    if (device) void this.switchMic();
  }

  /** Remote screen shares currently being received, keyed by peer id. */
  remoteScreens(): Map<string, MediaStream> {
    const out = new Map<string, MediaStream>();
    for (const [id, c] of this.conns) {
      const peer = store.peers.get(id);
      if (c.screen && peer?.sharing && c.screen.getVideoTracks().some((t) => t.readyState === 'live')) out.set(id, c.screen);
    }
    return out;
  }

  levelOf(peerId: string): number {
    return peerId === store.you ? this.localLevel : (this.conns.get(peerId)?.level ?? 0);
  }

  /** Asks the browser for the microphone and joins voice. Says what went wrong, or null. */
  joinVoice(): Promise<string | null> {
    if (this.mic) return Promise.resolve(null);
    this.joining ??= this.join().finally(() => (this.joining = null));
    return this.joining;
  }

  /** The microphone Settings picked, or the browser's own when that one is gone; else why there is none. */
  private async capture(): Promise<MediaStream | string> {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      this.micProblem = 'insecure';
      return tr("Voice needs HTTPS or localhost");
    }
    const audio = (deviceId?: string): MediaTrackConstraints => ({ ...(deviceId ? { deviceId: { exact: deviceId } } : {}), echoCancellation: true, noiseSuppression: true, autoGainControl: true });
    try {
      try {
        return await navigator.mediaDevices.getUserMedia({ audio: audio(this.config.device || undefined) });
      } catch (err) {
        // The microphone picked in Settings isn't there any more (unplugged): the browser's own instead.
        if (!this.config.device || !['OverconstrainedError', 'NotFoundError'].includes((err as Error).name)) throw err;
        return await navigator.mediaDevices.getUserMedia({ audio: audio() });
      }
    } catch (err) {
      const name = (err as Error).name;
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        this.micProblem = 'denied';
        return tr("The browser is blocking the microphone for this page");
      }
      if (name === 'NotFoundError') {
        this.micProblem = 'missing';
        return tr("No microphone was found on this computer");
      }
      return trf("Microphone unavailable: {0}", (err as Error).message);
    }
  }

  /** Reads the levels of `mic`, and makes the copy of its track that is sent. */
  private listen(mic: MediaStream): MediaStream {
    this.ensureAudioCtx();
    this.localAnalyser = null;
    if (this.audioCtx) {
      const src = this.audioCtx.createMediaStreamSource(mic);
      this.localAnalyser = this.audioCtx.createAnalyser();
      this.localAnalyser.fftSize = 1024;
      src.connect(this.localAnalyser);
    }
    return new MediaStream([mic.getAudioTracks()[0].clone()]);
  }

  private async join(): Promise<string | null> {
    const mic = await this.capture();
    this.listeners.forEach((fn) => fn());
    if (typeof mic === 'string') return mic;
    this.micProblem = null;
    this.mic = mic;
    this.sent = this.listen(mic);
    this.talking = false;
    this.gateOpen = false;
    const track = this.sent.getAudioTracks()[0];
    track.enabled = this.sending;
    for (const c of this.conns.values()) c.micSender = c.pc.addTrack(track, this.sent);
    this.changed();
    return null;
  }

  /** In voice, on to the microphone Settings now names: the others keep their connection and hear the new one. */
  private async switchMic() {
    const mic = await this.capture();
    if (typeof mic === 'string') return;
    // Left voice while the browser was looking for it: nothing to switch.
    if (!this.mic || !this.sent) return mic.getTracks().forEach((t) => t.stop());
    const [old, oldSent] = [this.mic, this.sent];
    this.mic = mic;
    this.sent = this.listen(mic);
    const track = this.sent.getAudioTracks()[0];
    track.enabled = this.sending;
    for (const c of this.conns.values()) void c.micSender?.replaceTrack(track).catch(() => {});
    for (const t of [...old.getTracks(), ...oldSent.getTracks()]) t.stop();
    this.listeners.forEach((fn) => fn());
  }

  /** The microphones the browser knows. Their names are only there once it has given the microphone. */
  async microphones(): Promise<{ id: string; label: string }[]> {
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      return all.filter((d) => d.kind === 'audioinput' && d.deviceId).map((d) => ({ id: d.deviceId, label: d.label }));
    } catch {
      return [];
    }
  }

  /** Whether the browser lets this page have the microphone: said yes, said no, hasn't been asked, or doesn't say. */
  async micPermission(): Promise<'granted' | 'denied' | 'prompt' | 'unknown'> {
    try {
      return (await navigator.permissions.query({ name: 'microphone' as PermissionName })).state;
    } catch {
      return this.micProblem === 'denied' ? 'denied' : this.mic ? 'granted' : 'unknown';
    }
  }

  leaveVoice() {
    if (!this.mic) return;
    for (const c of this.conns.values()) {
      if (c.micSender) {
        try {
          c.pc.removeTrack(c.micSender);
        } catch {
          // connection closed
        }
        c.micSender = undefined;
      }
    }
    for (const t of [...this.mic.getTracks(), ...(this.sent?.getTracks() ?? [])]) t.stop();
    this.mic = null;
    this.sent = null;
    this.localAnalyser = null;
    this.localLevel = this.micLevel = 0;
    this.talking = false;
    this.gateOpen = false;
    this.changed();
  }

  /** M, and the mute button: your microphone off, or back on. */
  toggleMute() {
    this.setMuted(!this.micOff);
  }

  setMuted(muted: boolean) {
    if (muted === this.micOff) return;
    this.micOff = muted;
    this.apply();
    this.listeners.forEach((fn) => fn());
  }

  /** Push to talk: you're heard while the key is held (see stopTalking). False when nothing is sent anyway: not in voice, an open mic, or your mic is off. */
  startTalking(): boolean {
    if (!this.mic || !this.config.pushToTalk || this.micOff) return false;
    if (!this.talking) {
      this.talking = true;
      this.apply();
    }
    return true;
  }

  stopTalking() {
    if (!this.talking) return;
    this.talking = false;
    this.apply();
  }

  /** Asks for a screen to share: null once you're sharing, else why not. */
  async startShare(): Promise<ShareFailure | null> {
    if (this.screen) return null;
    if (!window.isSecureContext || !navigator.mediaDevices?.getDisplayMedia) return { text: tr("Screen sharing needs HTTPS (or localhost).") };
    try {
      this.screen = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 15 }, audio: false });
    } catch (err) {
      return shareFailure(err as Error);
    }
    const track = this.screen.getVideoTracks()[0];
    track.contentHint = 'detail';
    track.addEventListener('ended', () => this.stopShare());
    for (const c of this.conns.values()) c.screenSender = c.pc.addTrack(track, this.screen);
    this.changed();
    return null;
  }

  stopShare() {
    if (!this.screen) return;
    for (const c of this.conns.values()) {
      if (c.screenSender) {
        try {
          c.pc.removeTrack(c.screenSender);
        } catch {
          // closed
        }
        c.screenSender = undefined;
      }
    }
    this.screen.getTracks().forEach((t) => t.stop());
    this.screen = null;
    this.changed();
  }

  /** Federation may arrive after local voice has already started; retain mic tracks while rebinding remote peers. */
  configureRoom(config: RoomVoiceConfig) {
    const selected = new Set(config.peerIds ?? [...store.peers.keys()].filter(id => id !== store.you));
    if (!config.enabled) {
      for (const id of new Set([...this.roomPeers, ...selected])) { this.drop(id); this.roomVoiceDisabled.add(id); }
      this.roomPeers.clear();
      this.roomGeneration = '';
      return;
    }
    store.ice = config.iceServers;
    const changed = this.roomGeneration !== config.generation;
    this.roomGeneration = config.generation;
    this.roomPeers = selected;
    for (const id of selected) {
      this.roomVoiceDisabled.delete(id);
      const connection = this.conns.get(id);
      if (connection && (changed || !updatePeerIce(connection.pc, config.iceServers))) this.drop(id);
      if (!this.conns.has(id) && id !== store.you && store.peers.has(id) && !store.peers.get(id)?.lite) this.connect(id);
    }
  }

  /** Called whenever the set of peers changes. */
  syncPeers() {
    // Nobody on the 2D view has voice (see PeerInfo.lite), so there's nothing to connect to.
    for (const [id, p] of store.peers) if (id !== store.you && !p.lite && !this.roomVoiceDisabled.has(id) && !this.conns.has(id)) this.connect(id);
    for (const id of [...this.conns.keys()]) if (!store.peers.has(id) || store.peers.get(id)!.lite) this.drop(id);
  }

  reset() {
    for (const id of [...this.conns.keys()]) this.drop(id);
  }

  /** Proximity voice: louder when you're close, never fully silent. */
  setVolume(peerId: string, volume: number) {
    const c = this.conns.get(peerId);
    if (c) c.audio.volume = Math.max(0, Math.min(1, volume));
  }

  async handleSignal(from: string, data: Signal) {
    if (this.roomVoiceDisabled.has(from)) return;
    const c = this.conns.get(from) ?? this.connect(from);
    const { pc } = c;
    try {
      if (data.description) {
        const collision = data.description.type === 'offer' && (c.makingOffer || pc.signalingState !== 'stable');
        c.ignoreOffer = !c.polite && collision;
        if (c.ignoreOffer) return;
        await pc.setRemoteDescription(data.description);
        if (data.description.type === 'offer') {
          await pc.setLocalDescription();
          this.signal(from, { description: pc.localDescription!.toJSON() });
        }
      } else if (data.candidate !== undefined) {
        try {
          await pc.addIceCandidate(data.candidate ?? undefined);
        } catch (err) {
          if (!c.ignoreOffer) throw err;
        }
      }
    } catch (err) {
      console.warn('rtc signal failed', err);
    }
  }

  private signal(to: string, data: Signal) {
    this.net.send({ t: 'rtc', to, data });
  }

  private ensureAudioCtx() {
    if (!this.audioCtx) {
      try {
        this.audioCtx = new AudioContext();
      } catch {
        this.audioCtx = null;
      }
    }
    void this.audioCtx?.resume();
  }

  private connect(id: string): Conn {
    const pc = new RTCPeerConnection({ iceServers: store.ice });
    const audio = new Audio();
    audio.autoplay = true;
    const c: Conn = { pc, polite: store.you < id, makingOffer: false, ignoreOffer: false, audio, level: 0 };
    this.conns.set(id, c);

    pc.onnegotiationneeded = async () => {
      try {
        c.makingOffer = true;
        await pc.setLocalDescription();
        this.signal(id, { description: pc.localDescription!.toJSON() });
      } catch (err) {
        console.warn('rtc negotiation failed', err);
      } finally {
        c.makingOffer = false;
      }
    };
    pc.onicecandidate = ({ candidate }) => this.signal(id, { candidate: candidate ? candidate.toJSON() : null });
    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === 'failed') pc.restartIce();
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') this.failListeners.forEach((fn) => fn(id));
    };
    pc.ontrack = ({ track, streams }) => {
      const stream = streams[0] ?? new MediaStream([track]);
      if (track.kind === 'audio') {
        c.audioStream = stream;
        audio.srcObject = stream;
        void audio.play().catch(() => {
          // Autoplay blocked until the user interacts; retry on the next click.
          window.addEventListener('pointerdown', () => void audio.play().catch(() => {}), { once: true });
        });
        this.ensureAudioCtx();
        if (this.audioCtx) {
          try {
            const src = this.audioCtx.createMediaStreamSource(stream);
            c.analyser = this.audioCtx.createAnalyser();
            c.analyser.fftSize = 1024;
            src.connect(c.analyser);
          } catch {
            // analyser is optional
          }
        }
      } else {
        c.screen = stream;
        track.addEventListener('unmute', () => this.listeners.forEach((fn) => fn()));
        track.addEventListener('ended', () => this.listeners.forEach((fn) => fn()));
      }
      this.listeners.forEach((fn) => fn());
    };

    // Share whatever we're already sending.
    if (this.sent) c.micSender = pc.addTrack(this.sent.getAudioTracks()[0], this.sent);
    if (this.screen) c.screenSender = pc.addTrack(this.screen.getVideoTracks()[0], this.screen);
    return c;
  }

  private drop(id: string) {
    const c = this.conns.get(id);
    if (!c) return;
    c.pc.close();
    c.audio.srcObject = null;
    this.conns.delete(id);
    this.listeners.forEach((fn) => fn());
  }

  private readonly levelBuf = new Uint8Array(1024);

  private sampleLevels() {
    const buf = this.levelBuf;
    const rms = (a: AnalyserNode) => {
      a.getByteTimeDomainData(buf);
      let s = 0;
      for (const v of buf) s += ((v - 128) / 128) ** 2;
      return Math.sqrt(s / buf.length);
    };
    this.micLevel = this.localAnalyser ? rms(this.localAnalyser) : 0;
    // An open mic sends only what's over its gate, and for a moment after: its hum and the keyboard stay here.
    if (this.mic && !this.config.pushToTalk) {
      const now = performance.now();
      if (this.micLevel >= gateLevel(this.config.gate)) this.gateUntil = now + GATE_HOLD_MS;
      const open = now < this.gateUntil;
      if (open !== this.gateOpen) {
        this.gateOpen = open;
        this.apply();
      }
    }
    this.localLevel = this.sending ? this.micLevel : 0;
    for (const c of this.conns.values()) c.level = c.analyser ? rms(c.analyser) : 0;
  }
}

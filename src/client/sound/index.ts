/**
 * Office sounds, mostly synthesized with Web Audio, with short local dog recordings: the room's air and a
 * humming fridge, workers typing while they work, footsteps, the coffee machine, birds outside the
 * windows by day and crickets at night, rain and thunder, the odd rustle, the gong, the dog
 * barking, and the dings when a worker needs you. And the lounge jukebox, whose tunes are in music.ts,
 * and up on the roof, the wind, the city far below and the DJ's drum and bass (../dnb.ts).
 *
 * Everything goes through one master gain that Settings turns down or mutes. Voice chat doesn't, and
 * the jukebox has a volume of its own.
 *
 * OfficeSound is all the rest of the office sees. What every sound shares (the context, the buses,
 * where your ears are, what runs every frame) is AudioCore in core.ts; each sound is a recipe in a
 * file of its own, beside this one (weather.ts, steps.ts and so on) or in its feature's folder
 * (features/cars/sound.ts, features/dog/sound.ts and so on), and this class only hands them the core.
 */
import type { GongWhy } from '../../shared/protocol';
import type { PingKind } from '../../shared/ping';
import { birdsong, Fridge, nightCrickets, startRoomTone, startWind } from './ambience';
import { ding } from './alerts';
import { bell } from '../features/reception/sound';
import { ball, type BallSound } from '../features/basketball/sound';
import { Dj, hiccup, pour } from '../features/bar/sound';
import { carDoor, crash, honk, lapBlip, lapCheer, Motors, type Engine } from '../features/cars/sound';
import { copterTakeoff } from '../features/doraemon/sound';
import { bonk, hatch, rung } from '../features/climbing/sound';
import { coffee } from '../features/coffee/sound';
import { diceClatter } from '../features/dice/sound';
import { honorChime } from '../features/honor-wall/sound';
import { allCollected, capsuleDraw, coinDing, flapRattle } from '../features/gacha/sound';
import { photoBeep, shutter } from '../features/photo-booth/sound';
import { AudioCore, type Hall, type Listener } from './core';
import { meow } from '../features/cat/sound';
import { owlHoot, owlWhistle } from '../features/owl/sound';
import { bark, yip, prepareDogAudio } from '../features/dog/sound';
import { airlock, cellDoor, thud } from '../features/workers/sound';
import { gong } from '../features/gong/sound';
import { Jukebox, type JukeboxPlay } from '../features/jukebox/sound';
import { needsYou } from '../features/needsyou/sound';
import { PingSound } from '../features/ping/sound';
import type { Pos } from './places';
import { Footsteps, pageTurn, paper } from './steps';
import { toss, type TossSound } from '../features/bargames/sound';
import { curtainSwish, revealDing } from '../features/wardrobe/sound';
import { fidgeting, Typing } from './typing';
import { Rain, thunder } from './weather';

export class OfficeSound {
  private readonly a: AudioCore = new AudioCore({ start: (ctx) => this.start(ctx), touched: () => this.music.touched() });
  private readonly music = new Jukebox(this.a, (text) => this.onMusicError?.(text));
  private readonly dj = new Dj(this.a);
  private readonly typing = new Typing(this.a);
  private readonly feet = new Footsteps(this.a);
  private readonly motors = new Motors(this.a);
  private readonly fridge = new Fridge(this.a);
  private readonly rain = new Rain(this.a);
  private readonly birds = birdsong(this.a);
  private readonly crickets = nightCrickets(this.a);
  private readonly fidgets = fidgeting(this.a, this.typing);
  private readonly pings = new PingSound(this.a);
  /** A stream that won't play here. */
  onMusicError?: (text: string) => void;
  /** How many of each sound have played, for quick checks from the console. */
  readonly played: Record<string, number> = this.a.played;

  constructor() {
    // What the room does every frame, in this order (it's the order the random numbers are drawn in).
    this.a.every((now) => this.music.hearJukebox(now));
    this.a.every((now) => this.typing.scheduleTyping(now));
    this.a.every((now) => this.fridge.tickFridge(now));
    this.a.every((now) => this.birds.tick(now));
    this.a.every((now) => this.crickets.tick(now));
    this.a.every((now) => this.rain.tickRain(now));
    this.a.every((now) => this.fidgets.tick(now));
  }

  /** Audio has just started (see AudioCore.unlock): the jukebox and the DJ join the graph, and the room starts up. */
  private start(ctx: AudioContext) {
    void prepareDogAudio(ctx);
    this.music.connect(ctx);
    this.dj.connect(this.music.musicBus);
    this.a.applyVolume();
    this.music.applyMusicVolume();
    this.music.applyJukebox();
    this.a.applyVisibility();
    startRoomTone(this.a);
    this.fridge.startFridge();
    startWind(this.a);
    this.a.applyOutdoors();
    this.dj.applyDj();
    const now = ctx.currentTime;
    this.birds.start(now);
    this.crickets.start(now);
    this.fidgets.start(now);
  }

  // ---- The room and you ---------------------------------------------------------------------------

  /** Volume is 0–1; muted silences everything without losing the level. */
  setVolume(volume: number, muted: boolean) {
    this.a.setVolume(volume, muted);
  }

  /** The weather outside (see world/sky.ts), every frame. */
  setWeather(rain: number, night: number) {
    this.a.setWeather(rain, night);
  }

  /** Output level (RMS) right now, for headless checks. */
  level(): number {
    return this.a.level();
  }

  /** The jukebox's level (RMS) where you stand, after your music volume. A stream doesn't show here. */
  musicLevel(): number {
    return this.music.musicLevel();
  }

  get state(): AudioContextState | 'locked' {
    return this.a.state;
  }

  /** How many rows the floor's back office is built out: in there you're indoors too. */
  get wing(): number {
    return this.a.wing;
  }

  set wing(level: number) {
    this.a.wing = level;
  }

  /** Moves your ears and schedules whatever the room does next. */
  update(l: Listener) {
    this.a.update(l);
  }

  /** On a map of its own, `hall` (see Hall); null back in the office. */
  setHall(hall: Hall | null) {
    this.a.hall = hall;
  }

  /** Up on the roof (true), or inside on a floor: the office's hum gives way to the wind and the city. */
  setOutdoors(on: boolean) {
    this.a.setOutdoors(on);
  }

  // ---- Workers, footsteps and paper (typing.ts, steps.ts) ---------------------------------------

  /** The worker at desk (x, z) types while `on`. */
  setTyping(id: string, x: number, z: number, on: boolean) {
    this.typing.setTyping(id, x, z, on);
  }

  removeTypist(id: string) {
    this.typing.removeTypist(id);
  }

  /** One of your own footsteps, with your feet at `feet`: `pace` is 0 at a walk, 1 at a run. */
  step(feet: Pos, pace = 0) {
    this.feet.step(feet, pace);
  }

  /** Landing a jump, `hard` from 0 (a hop) to 1 (off the loft). */
  land(feet: Pos, hard = 0.5) {
    this.feet.land(feet, hard);
  }

  paper() {
    paper(this.a);
  }

  pageTurn() {
    pageTurn(this.a);
  }

  /** Someone else's footstep, on the office floor unless `y` says where else. */
  stepAt(x: number, z: number, y = 0, pace = 0) {
    this.feet.stepAt({ x, y, z }, pace);
  }

  // ---- The ladder and the dungeon (features/climbing, features/workers) ------------

  rung(soft = false) {
    rung(this.a, soft);
  }

  hatch(at: Pos, open: boolean) {
    hatch(this.a, at, open);
  }

  cellDoor(at: Pos, open: boolean) {
    cellDoor(this.a, at, open);
  }

  thud(at: Pos) {
    thud(this.a, at);
  }

  airlock(at: Pos, what: 'door' | 'alarm' | 'blow') {
    airlock(this.a, at, what);
  }

  bonk() {
    bonk(this.a);
  }

  copterTakeoff() {
    copterTakeoff(this.a);
  }

  lapCheer() {
    lapCheer(this.a);
  }

  lapBlip() {
    lapBlip(this.a);
  }

  // ---- Games (bargames and basketball) -------------------------------------

  toss(kind: TossSound, at: Pos) {
    toss(this.a, kind, at);
  }

  ball(kind: BallSound, at: Pos, speed: number) {
    ball(this.a, kind, at, speed);
  }

  /** The lobby's service bell (features/reception). */
  bell() {
    bell(this.a);
  }

  /** The dice landing on the lobby's table, at each of `hits` (seconds from now). */
  dice(at: Pos, hits: readonly number[]) {
    diceClatter(this.a, at, hits);
  }

  /** A milestone plaque lighting up on the lobby's honor wall, at `at`. */
  honorMilestone(at: Pos) {
    honorChime(this.a, at);
  }

  /** A coin landing in the lobby's jar, for the whole floor to hear (features/gacha). */
  coinDing(at: Pos) {
    coinDing(this.a, at);
  }

  /** The lobby's capsule machine turning for a draw: the coins in, the crank, the chute and the pop (each `when`, seconds from now). */
  capsuleDraw(at: Pos, when: Parameters<typeof capsuleDraw>[2]) {
    capsuleDraw(this.a, at, when);
  }

  /** Its flap rattling shut: not enough coins. */
  flapRattle(at: Pos) {
    flapRattle(this.a, at);
  }

  /** Every prize is out of the machine: a little tune instead of a draw. */
  allCollected(at: Pos) {
    allCollected(this.a, at);
  }

  /** A count of the photo booth's countdown, from the booth (features/photo-booth). */
  photoBeep(at: Pos) {
    photoBeep(this.a, at);
  }

  /** The photo booth's shutter as its flash goes. */
  shutter(at: Pos) {
    shutter(this.a, at);
  }

  // ---- The cars in the garage (features/cars) -----------------------------------------------------

  setEngines(running: Engine[]) {
    this.motors.setEngines(running);
  }

  honk(at: Pos, high: boolean) {
    honk(this.a, at, high);
  }

  carDoor(at: Pos) {
    carDoor(this.a, at);
  }

  crash(at: Pos, speed: number) {
    crash(this.a, at, speed);
  }

  // ---- The lobby's dressing room (features/wardrobe) ---------------------------------------------

  /** The fitting booth's curtain swept along its rail, for `len` seconds. */
  curtain(at: Pos, len: number) {
    curtainSwish(this.a, at, len);
  }

  /** The curtain opening on a new look. */
  reveal(at: Pos) {
    revealDing(this.a, at);
  }

  // ---- The kitchen, the dog, the weather, the gong, the dings --------------------------------------

  coffee() {
    coffee(this.a);
  }

  bark(x: number, z: number, times: number) {
    bark(this.a, x, z, times);
  }

  yip(x: number, z: number) {
    yip(this.a, x, z);
  }

  meow(x: number, z: number) {
    meow(this.a, x, z);
  }

  /** Someone whistles for the owl, from where they stand (see features/owl/summon.ts). */
  owlWhistle(at: Pos) {
    owlWhistle(this.a, at);
  }

  /** The owl hoots softly as it brings you a new reply (see features/owl/news.ts). */
  owlHoot(at: Pos) {
    owlHoot(this.a, at);
  }

  thunder(delay: number, loud: number) {
    // Nothing carries it, out in space.
    if (this.a.hall?.vacuum) return;
    thunder(this.a, delay, loud);
  }

  gong(why: GongWhy) {
    gong(this.a, why);
  }

  ding(kind: 'done' | 'needs_input') {
    ding(this.a, kind);
  }

  /** The alarm for a worker that needs you, or (`again`) the soft reminder while it still does. */
  needsYou(again = false) {
    needsYou(this.a, again);
  }

  /** A ping landing on your floor (features/ping) at `volume` (0–1): its own sound, or lolPing's file at `url`. */
  ping(kind: PingKind, volume: number, url?: string) {
    this.pings.play(kind, volume, url);
  }

  /** The ping wheel moving onto another slice. */
  pingTick(volume: number, url?: string) {
    this.pings.tick(volume, url);
  }

  // ---- The rooftop bar (features/bar) -------------------------------------------------------------

  /** The DJ's set on the roof, `clock` saying how far into it it is (see djTime); null stops it. */
  setDj(clock: (() => number) | null) {
    this.dj.setDj(clock);
  }

  horn() {
    this.dj.horn();
  }

  pour(at: Pos) {
    pour(this.a, at);
  }

  hiccup() {
    hiccup(this.a);
  }

  // ---- The jukebox (features/jukebox) -------------------------------------------------------------

  /** What the jukebox on your floor plays, or null for nothing. It starts once the browser allows audio. */
  setJukebox(play: JukeboxPlay | null) {
    this.music.setJukebox(play);
  }

  /** Your own jukebox volume, 0–1, apart from the office sounds'. */
  setMusicVolume(volume: number, muted: boolean) {
    this.music.setMusicVolume(volume, muted);
  }

  /** 1 on each beat of the tune, falling to 0 before the next, for the jukebox's lights. */
  beat(): number {
    return this.music.beat();
  }
}

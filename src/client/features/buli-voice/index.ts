import type { Ctx } from '../../core/context';
import { store } from '../../state';
import { visiting } from '../../shared/visitor';
import { tr } from '../../i18n';
import { h } from '../../ui/dom';
import { registerPersonalSetting } from '../../ui/settings-sections';
import { BULI_VOICE_PATH, BULI_VOICE_IDLE_MS } from '../../../shared/buli-voice';
import { captureBuli } from './capture';
import { installBuliLive, type LiveSession } from '../buli-live';

export interface BuliVoiceBar {
  open(): void;
  active(): boolean;
  busy(): boolean;
  fill(text: string): void;
  send(text: string): Promise<void>;
  close(): void;
  /** Shows what Buli is saying aloud, so far. */
  say(text: string): void;
}
const preference = 'agent-office.buli-voice';

export function installBuliVoice(ctx: Ctx, bar: BuliVoiceBar) {
  if (visiting()) return;
  let enabled = localStorage.getItem(preference) !== 'off';
  let mic: Awaited<ReturnType<typeof captureBuli>> | undefined;
  let starting = false, listening = false, processing = false, talking = false;
  let generation = 0, lastSpeech = 0, retryAt = 0, keepAt = 0;
  let floor: string | null = null;
  let denied = false;
  let release: ReturnType<typeof setTimeout> | undefined;
  const live = installBuliLive(ctx);
  /** The Gemini Live conversation after a call. While it is up the dictation below is not used. */
  let session: LiveSession | undefined;
  /** The microphone from the call on, kept while Live connects, so the first sentence is not lost. */
  let connecting: Float32Array[] | undefined;
  /** The newest call window that came while another was being checked; it goes once that check is back. */
  let held: string | undefined;
  // A named local desktop observer has a member badge. The server confirms ownership before getUserMedia.
  const owner = () => store.me.visitor !== true && !!store.you;
  const wanted = () => enabled && owner() && document.visibilityState === 'visible' && document.hasFocus() && ctx.inOffice() && ctx.player.pos.y <= 1;
  const post = async (body: Record<string, unknown>, signal?: AbortSignal) => {
    const res = await fetch(BULI_VOICE_PATH, { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({ ...body, peer:store.you }), signal });
    if (!res.ok) throw new Error('unavailable');
    return res.json();
  };
  let request: AbortController | undefined;
  /** Stops listening. The microphone stays open: the desktop app asks before every new capture, and its own
   * consent dialog takes focus, so releasing it here would ask again on every return to the window. */
  function pause() {
    generation++;
    request?.abort(); request = undefined;
    if (talking) bar.close();
    session?.close(); session = undefined; connecting = undefined;
    talking = false;
    listening = false;
    processing = false;
    held = undefined;
    void post({action:'close'}).catch(()=>{});
  }
  function stop() {
    pause();
    clearTimeout(release); release = undefined;
    mic?.stop(); mic = undefined;
  }
  /** Before Buli is called only the rolling windows are heard (a name); once it listens, only whole phrases (sentences). */
  async function phrase(pcm: string, rolling: boolean) {
    if (session || connecting) return;
    if (!listening || !wanted() || bar.busy() || rolling === talking) return;
    // A check of a call can take seconds on a busy machine: a second call in that time must not be lost.
    if (processing) { if (rolling) held = pcm; return; }
    processing = true;
    const version = generation;
    request = new AbortController();
    try {
      const r = await post({action:'audio',pcm},request.signal);
      if (version !== generation || !wanted()) return;
      // Woken, it listens to sentences now: a call window kept meanwhile has nothing left to say.
      if (r.wake) { held = undefined; bar.open(); talking = bar.active(); lastSpeech = Date.now(); mic?.restart(); if (talking) void converse(version); }
      // Room noise comes back as a bare 「。」 or a filler sound; that is not something said to Buli.
      else if (talking && bar.active() && typeof r.text === 'string' && !/^[嗯啊呃哦唔]?$/u.test(r.text.replace(/[\s\p{P}]/gu, ''))) {
        const text = Array.from(r.text.trim()).slice(0,200).join('');
        bar.fill(text);
        // Keep the recognized sentence visible before it goes, just like typing then Enter.
        await new Promise(resolve=>setTimeout(resolve,900));
        if (version === generation && wanted() && bar.active()) {
          await bar.send(text);
          if (version === generation && wanted() && bar.active()) await post({action:'keep',listening:true});
        }
        lastSpeech = Date.now();
      }
    } catch {
      if (version === generation) { pause(); retryAt=Date.now()+30_000; }
    } finally {
      if (version === generation) {
        processing=false; request=undefined;
        const next = held; held = undefined;
        if (next) void phrase(next, true);
      }
    }
  }
  /** Talks through Gemini Live when it can be had; otherwise, or once it drops, the dictation above carries on. */
  async function converse(version: number) {
    const kept: Float32Array[] = connecting = [];
    const opened = await live.open({
      heard: text => { bar.fill(text); lastSpeech = Date.now(); },
      said: text => { bar.say(text); lastSpeech = Date.now(); },
      active: () => { lastSpeech = Date.now(); },
      ended: () => { if (session === opened) { session = undefined; mic?.restart(); } },
    });
    if (connecting === kept) connecting = undefined;
    if (!opened) return;
    if (version !== generation || !talking) return opened.close();
    session = opened;
    kept.forEach(frame => opened.push(frame));
  }
  async function start() {
    starting = true;
    const version = generation;
    try {
      const r = await post({action:'open'});
      if (!r.ready) { retryAt=Date.now()+30_000; return; }
      if (version !== generation || !wanted()) return;
      // A blur from the consent dialog itself must not throw away the answer: keep the capture for the next try.
      if (!mic) {
        const captured = await captureBuli(pcm=>void phrase(pcm,false),()=>{ lastSpeech=Date.now(); },pcm=>void phrase(pcm,true));
        // About 8 s at most: a session that takes longer has given up already.
        captured.listen(frame=>{ if (connecting) { if (connecting.length < 400) connecting.push(frame); } else session?.push(frame); });
        if (!enabled) { captured.stop(); return; }
        mic = captured;
      }
      if (version !== generation || !wanted()) return;
      listening = true; floor=store.floor; keepAt=Date.now();
    } catch (error) {
      denied = error instanceof DOMException && (error.name==='NotAllowedError' || error.name==='PermissionDeniedError');
      retryAt=Date.now()+30_000;
    } finally { starting=false; }
  }
  function reconcile() {
    if (!wanted() || (listening && floor !== store.floor)) { if (listening || starting || talking) pause(); return; }
    if (talking && (!bar.active() || (!processing && !bar.busy() && Date.now()-lastSpeech >= BULI_VOICE_IDLE_MS))) {
      pause(); retryAt=Date.now()+1000; return;
    }
    if (!listening && !starting && !denied && Date.now() >= retryAt) void start();
    if (listening && !processing && Date.now()-keepAt > 10_000) {
      keepAt=Date.now(); void post({action:'keep',listening:talking}).catch(()=>{pause();retryAt=Date.now()+30_000;});
    }
  }
  // Away from the window for a while, the microphone is released; the next return asks once.
  window.addEventListener('blur',()=>{ pause(); clearTimeout(release); release=setTimeout(stop,5*60_000); });
  window.addEventListener('focus',()=>{ clearTimeout(release); release=undefined; reconcile(); });
  document.addEventListener('visibilitychange',reconcile);
  window.addEventListener('pagehide',()=>{mic?.stop();void fetch(BULI_VOICE_PATH,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'close',peer:store.you}),keepalive:true});});
  ctx.ticks.add('pre',reconcile);
  registerPersonalSetting(()=>{
    const toggle=h('button.ui-switch',{type:'button',role:'switch','aria-label':tr('Buli voice')});
    const state=h('span');
    const paint=()=>{toggle.setAttribute('aria-checked',String(enabled));state.textContent=tr(enabled?'On':'Off');};
    toggle.addEventListener('click',()=>{enabled=!enabled;localStorage.setItem(preference,enabled?'on':'off');denied=false;retryAt=0;paint();if(!enabled)stop();else reconcile();});
    paint();return {title:tr('Buli voice'),body:[h('div.ui-field-row',{},toggle,state)]};
  },'sound');
}

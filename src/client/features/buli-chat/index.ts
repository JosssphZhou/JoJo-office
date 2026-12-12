// Talking with the floor's dog: walk up to it and press P, type, and it answers in a bubble over its head, from
// the dog's own model on the server (api.ts). Opening the talk bar gives it a pat, so it turns to you and wags;
// it sits and listens while it thinks, wags as it answers, and dozes off when the model can't answer. The view
// stays yours while the bar is open. Visitors,
// in the visitor office or at the office's LAN door, aren't offered it (the server answers them with nothing).
import * as THREE from 'three';
import type { Ctx } from '../../core/context';
import type { Parts } from '../../core/parts';
import { visiting } from '../../shared/visitor';
import { store } from '../../state';
import { setDogTalk } from '../dog/talk';
import { askBuli, type ChatLine } from './api';
import { openTalkBar, type TalkBar } from './bar';
import { Bubble } from './bubble';
import { placeConversation } from './view';
import { installBuliVoice } from '../buli-voice';

/** How long it wags after it answers (s). */
const WAG_S = 3;

export function installBuliChat(ctx: Ctx, parts: Pick<Parts, 'dog'>) {
  const dog = parts.dog;
  /** What was said, for the next question to carry (api.ts takes the last few). */
  const said: ChatLine[] = [];
  let bar: TalkBar | null = null;
  let bubble: Bubble | null = null;
  /** Which question the bubble is waiting on, so an answer to one asked before the bar closed is dropped. */
  let asked = 0;
  let wagUntil = 0;
  let waiting = false;

  const can = () => !visiting() && store.me.visitor !== true && ctx.inOffice() && !!store.dog;

  function open(typing = true) {
    if (bar || !can()) return;
    ctx.activities.stopAll('start');
    // A pat: it stops, turns to you and wags, for everyone to see.
    ctx.net.send({ t: 'dog.pet' });
    bar = openTalkBar(ctx, {
      name: dog.name,
      typing,
      send,
      onClose() {
        asked++;
        waiting = false;
        bar = null;
        bubble?.dispose();
        bubble = null;
        dog.pose = null;
        dog.bubbles.talking = false;
      },
    });
    bubble = new Bubble(bar.layer);
  }

  async function send(text: string) {
    if (!bar || !bubble) return;
    const id = ++asked;
    waiting = true;
    bar.waiting(true);
    bubble.show('thinking');
    // Its own bubbles (what it's thinking, a woof) make way for this one till the bar closes.
    dog.bubbles.talking = true;
    // Another pat, so it comes back round to you if it had wandered off a little, and sits and listens.
    ctx.net.send({ t: 'dog.pet' });
    dog.pose = 'sit';
    const history = said.slice();
    said.push({ from: 'me', text });
    const r = await askBuli(text, history);
    if (id !== asked || !bar || !bubble) return;
    waiting = false;
    bar.waiting(false);
    bubble.show(r.asleep ? 'asleep' : 'saying', r.reply);
    if (r.asleep) {
      // Nodded off: what it said wasn't really an answer, so it isn't kept.
      said.pop();
      dog.pose = 'nap';
      return;
    }
    said.push({ from: 'buli', text: r.reply });
    dog.pose = 'wag';
    wagUntil = performance.now() + WAG_S * 1000;
  }

  setDogTalk({ can, open });
  // Typing uses the existing modal focus rules. Between lines this is an ordinary overlay.
  ctx.keys.add('activity', (e) => {
    if (!bar || e.code !== 'KeyP') return false;
    e.preventDefault();
    bar.focus();
    return true;
  });
  ctx.windowOpened.add(() => {
    if (bar && !bar.editing) bar.close();
  });
  // Voice uses this bar's existing send and close paths. A spoken call opens it without typing, so the mouse
  // keeps the view while you talk.
  const input = () => (bar ? document.querySelector<HTMLInputElement>('.buli-bar .buli-input') : null);
  installBuliVoice(ctx, { open: () => open(false), active: () => !!bar, busy: () => waiting,
    fill: text => { const el = input(); if (el) el.value = text; },
    send: async text => { const el = input(); if (el) el.value = ''; await send(text); },
    close: () => { waiting = false; bar?.close(); },
    say: text => {
      if (!bubble) return;
      // Its words while it says them aloud (buli-live): what the boss said makes way.
      const el = input(); if (el) el.value = '';
      dog.bubbles.talking = true;
      bubble.show('saying', text);
      dog.pose = 'wag';
      wagUntil = performance.now() + WAG_S * 1000;
    },
  });

  const head = new THREE.Vector3();
  ctx.ticks.add('hud', ({ now }) => {
    if (!bar || !bubble) return;
    // Off the floor (the elevator, another map), there's no dog to talk to.
    if (!can()) return bar.close();
    if (dog.pose === 'wag' && now > wagUntil) dog.pose = null;
    dog.bubbles.at(head);
    const r = ctx.canvas.getBoundingClientRect();
    placeConversation(bar, bubble, head, ctx.camera, r.width, r.height);
  });
}

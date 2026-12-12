// The conversation never owns the camera. Only its overlays move: keep the reply above the talk bar
// and the on-screen keyboard. A dog outside the view keeps a readable, tailless bubble at the edge.
import type * as THREE from 'three';
import type { TalkBar } from './bar';
import type { Bubble } from './bubble';

export function placeConversation(bar: TalkBar, bubble: Bubble, head: THREE.Vector3, camera: THREE.Camera, width: number, height: number) {
  const vv = window.visualViewport;
  const top = vv?.offsetTop ?? 0;
  const bottom = Math.min(height, top + (vv?.height ?? height));
  bubble.place(head, camera, width, height, Math.max(top, 64), Math.min(bottom, bar.bounds.top - 12));
}

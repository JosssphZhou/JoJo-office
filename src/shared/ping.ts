// 从正上方顺时针，和 lolPing 原版顺序一致
export const PING_KINDS = ['danger', 'push', 'onmyway', 'allin', 'assist', 'vision', 'missing', 'enemyvision'] as const;
export type PingKind = typeof PING_KINDS[number];
// 危险、推进、正在路上、全军出击、请求协助、需要视野、敌人消失、敌方视野
export type PingTarget =
  | { type: 'ground' }
  | { type: 'worker'; id: string }
  | { type: 'pet'; id: string }
  | { type: 'board'; id: string };
export interface PingSend { t: 'ping.send'; kind: PingKind; at: [number, number, number]; target: PingTarget }
export interface PingEvent { t: 'ping'; id: string; from: string; kind: PingKind; at: [number, number, number]; target: PingTarget; ts: number }
export const PING_LIFE_MS = 4000; // 场景动画显示多久

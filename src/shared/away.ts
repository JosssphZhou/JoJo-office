export type AwayState = 'here' | 'smoke' | 'out' | 'ride' | 'idle';
// here 在电脑前，smoke 抽烟，out 出门，ride 骑车，idle 空闲检测判定离开（只能由后端写）
export type AwayPick = 'hour' | 'halfday' | 'ride';
export interface AwayStatus {
  state: AwayState;
  since: number;        // 进入这个状态的时间，毫秒
  until: number | null; // 预计回来的时间，毫秒；here 时为 null
  source: 'office' | 'idle';
}

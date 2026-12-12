/** The full Herdr client shares live.* frames and input with employee terminals. */
export const BOSS_HERDR = 'boss-herdr' as const;
export const BOSS_HERDR_STATUS = '/boss/herdr/status';
export type BossHerdrClientMsg =
  | { t: 'live.visible'; workerId: typeof BOSS_HERDR; visible: boolean }
  | { t: 'live.resize'; workerId: typeof BOSS_HERDR; cols: number; rows: number };

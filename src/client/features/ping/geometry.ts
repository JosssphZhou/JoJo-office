/*
 * The ping wheel's size and which slice the mouse is on.
 * Reuses code from lolPing (MIT, darrenprx): src/shared/geometry.ts, https://github.com/darrenprx/lolPing
 * Copyright (c) 2026 Danrui Meng. MIT License: https://github.com/darrenprx/lolPing/blob/main/LICENSE
 */

/** Wheel geometry in CSS pixels. */
export const WHEEL = { innerR: 86, outerR: 188, extR: 288, iconR: 137, iconSize: 48 } as const;

/** How far (px) the mouse goes with the button down before the wheel opens. */
export const DRAG_THRESHOLD = 8;

/**
 * Slice under an offset from the wheel centre. Screen coordinates (y down).
 * Returns -1 inside the dead zone, else 0..7 where 0 = N and indices go clockwise.
 * Slices are 45° wide and centred on the compass directions.
 */
export function pickSlice(dx: number, dy: number, deadZone: number = WHEEL.innerR): number {
  if (Math.hypot(dx, dy) < deadZone) return -1;
  const deg = ((Math.atan2(dy, dx) * 180) / Math.PI + 90 + 22.5 + 360) % 360;
  return Math.floor(deg / 45) % 8;
}

/** Shrinks the wheel to fit a small window: the pointer's offsets are divided by the same factor, so slices match the drawing. */
export function wheelScale(width: number, height: number): number {
  const room = Math.min(width, height) - 32;
  return Math.max(0.4, Math.min(1, room / (2 * WHEEL.outerR + 64)));
}

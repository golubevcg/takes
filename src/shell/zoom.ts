/**
 * Zoom steps, as in Chrome: Cmd/Ctrl with + and − or the mouse wheel moves one step, Cmd/Ctrl+0
 * goes back to 100%. The whole window scales: the page, its type and the UI around it.
 */

export const ZOOM_STEPS: readonly number[] = [
  0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3,
];

export const ZOOM_STORAGE_KEY = 'takes.zoom';

const MIN = 0.5;
const MAX = 3;

/** The step after `current` in this direction; it stays at the ends. */
export function stepZoom(current: number, direction: 1 | -1): number {
  if (direction > 0) return ZOOM_STEPS.find((step) => step > current + 0.001) ?? MAX;
  return [...ZOOM_STEPS].reverse().find((step) => step < current - 0.001) ?? MIN;
}

/** A stored zoom: anything unreadable is 100%, anything out of range is clamped. */
export function parseZoom(value: string | null): number {
  const zoom = Number(value);
  if (!value || !Number.isFinite(zoom) || zoom <= 0) return 1;
  return Math.min(MAX, Math.max(MIN, zoom));
}

/** "110%". */
export function zoomLabel(zoom: number): string {
  return `${Math.round(zoom * 100)}%`;
}

/** Wheel movement in pixels that makes one step. A mouse wheel notch is about 100. */
const WHEEL_STEP = 40;
/** A pause this long (ms) starts a new gesture. */
const WHEEL_PAUSE = 400;
/** Lines (Firefox's line mode) in pixels. */
const LINE = 40;

/**
 * Turns wheel events into zoom steps. A mouse wheel notch is one step; a touchpad pinch, which
 * comes as many small movements, adds up until it is worth one. One event never moves more than
 * one step, so a fast wheel doesn't skip.
 */
export class WheelZoom {
  private total = 0;
  private last = -Infinity;

  /** Returns 1 to zoom in, −1 to zoom out, or 0 for no step yet. */
  push(deltaY: number, deltaMode: number, time: number): 1 | -1 | 0 {
    if (time - this.last > WHEEL_PAUSE) this.total = 0;
    this.last = time;
    const pixels = deltaMode === 1 ? deltaY * LINE : deltaMode === 2 ? deltaY * 800 : deltaY;
    // Turning back cancels what was gathered the other way.
    if (Math.sign(pixels) !== Math.sign(this.total)) this.total = 0;
    this.total += pixels;
    if (Math.abs(this.total) < WHEEL_STEP) return 0;
    const direction = this.total < 0 ? 1 : -1; // wheel up (negative) zooms in
    this.total = 0;
    return direction;
  }
}

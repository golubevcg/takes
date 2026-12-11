import { describe, expect, it } from 'vitest';
import { WheelZoom, ZOOM_STEPS, parseZoom, stepZoom, zoomLabel } from './zoom';

describe('zoom steps', () => {
  it('moves one step at a time and stops at the ends', () => {
    expect(stepZoom(1, 1)).toBe(1.1);
    expect(stepZoom(1, -1)).toBe(0.9);
    expect(stepZoom(1.25, 1)).toBe(1.5);
    expect(stepZoom(3, 1)).toBe(3);
    expect(stepZoom(0.5, -1)).toBe(0.5);
  });

  it('goes to the nearest step from a value between steps', () => {
    expect(stepZoom(1.2, 1)).toBe(1.25);
    expect(stepZoom(1.2, -1)).toBe(1.1);
  });

  it('visits every step in both directions', () => {
    const up: number[] = [0.5];
    while (up.length < 30 && up.at(-1) !== 3) up.push(stepZoom(up.at(-1) ?? 1, 1));
    expect(up).toEqual([...ZOOM_STEPS]);
    const down: number[] = [3];
    while (down.length < 30 && down.at(-1) !== 0.5) down.push(stepZoom(down.at(-1) ?? 1, -1));
    expect(down).toEqual([...ZOOM_STEPS].reverse());
  });

  it('reads a stored zoom, clamped, and 100% for anything else', () => {
    expect(parseZoom('1.25')).toBe(1.25);
    expect(parseZoom('9')).toBe(3);
    expect(parseZoom('0.1')).toBe(0.5);
    expect(parseZoom(null)).toBe(1);
    expect(parseZoom('')).toBe(1);
    expect(parseZoom('big')).toBe(1);
    expect(parseZoom('-2')).toBe(1);
  });

  it('labels a zoom in percent', () => {
    expect(zoomLabel(1)).toBe('100%');
    expect(zoomLabel(0.67)).toBe('67%');
    expect(zoomLabel(1.1)).toBe('110%');
  });
});

describe('wheel zoom', () => {
  it('takes one step for each notch of a mouse wheel', () => {
    const wheel = new WheelZoom();
    expect(wheel.push(-100, 0, 0)).toBe(1);
    expect(wheel.push(-100, 0, 50)).toBe(1);
    expect(wheel.push(100, 0, 100)).toBe(-1);
  });

  it('adds up the small movements of a pinch', () => {
    const wheel = new WheelZoom();
    const steps = Array.from({ length: 10 }, (_, i) => wheel.push(-10, 0, i * 16));
    expect(steps.filter((s) => s === 1)).toHaveLength(2);
    expect(steps.filter((s) => s === -1)).toHaveLength(0);
  });

  it('forgets a small movement after a pause, or when turning back', () => {
    const wheel = new WheelZoom();
    expect(wheel.push(-30, 0, 0)).toBe(0);
    expect(wheel.push(-30, 0, 1000)).toBe(0);
    expect(wheel.push(30, 0, 1010)).toBe(0);
    expect(wheel.push(-30, 0, 1020)).toBe(0);
  });

  it('counts lines as pixels', () => {
    expect(new WheelZoom().push(3, 1, 0)).toBe(-1);
  });
});

import { describe, expect, it } from 'vitest';
import type { DailyBar } from '../market-data/yahoo.client.js';
import { completeBars, crossings, slopeOf, smaAt, smaPoint } from './sma.js';

const flat = (n: number, v = 100) => Array.from({ length: n }, () => v);

describe('smaAt', () => {
  it('averages the window ending at index', () => {
    expect(smaAt([1, 2, 3, 4], 2, 3)).toBe(3.5);
  });
  it('is null without enough history', () => {
    expect(smaAt([1, 2], 3, 1)).toBeNull();
  });
});

describe('slopeOf', () => {
  it('is up for a steadily rising series', () => {
    const closes = Array.from({ length: 40 }, (_, i) => 100 * 1.01 ** i);
    expect(slopeOf(closes, 20).slope).toBe('up');
  });
  it('is flat with 0 pct for constant closes', () => {
    expect(slopeOf(flat(40), 20)).toEqual({ slope: 'flat', slopePct: 0 });
  });
  it('is down for a falling series', () => {
    const closes = Array.from({ length: 40 }, (_, i) => 100 * 0.99 ** i);
    expect(slopeOf(closes, 20).slope).toBe('down');
  });
  it('is null when fewer than period + 20 closes', () => {
    expect(slopeOf(flat(39), 20)).toEqual({ slope: null, slopePct: null });
  });
  it('calls a long line that moved less than 1% in 20 sessions flat (TSLA SMA 150, Dec 2026: +0.47%)', () => {
    // 150 flat closes, then a gentle drift: the SMA moves ~0.5% over the last 20 sessions.
    const closes = [...flat(150), ...Array.from({ length: 20 }, (_, i) => 100 + (i + 1) * 0.35)];
    const r = slopeOf(closes, 150);
    expect(r.slopePct).toBeGreaterThan(0.3);
    expect(r.slopePct).toBeLessThan(1);
    expect(r.slope).toBe('flat');
  });
});

describe('crossings', () => {
  it('reports every period crossed above on a jump', () => {
    const result = crossings([...flat(220), 120]);
    expect(result.map((c) => c.period)).toEqual([20, 50, 100, 150, 200]);
    expect(result.every((c) => c.dir === 'above')).toBe(true);
    expect(result[0]).toMatchObject({ period: 20, dir: 'above' });
  });
  it('reports below on a drop', () => {
    const result = crossings([...flat(220), 80]);
    expect(result.every((c) => c.dir === 'below')).toBe(true);
  });
  it('does not cross when the last close equals the SMA', () => {
    expect(crossings(flat(221))).toEqual([]);
  });
  it('counts a previous close equal to SMA(t-1) as below-or-equal', () => {
    // SMA(t-1) of 20 closes of 100 is 100; prev close 100 <= 100, last 101 > SMA
    expect(crossings([...flat(220), 101]).some((c) => c.period === 20 && c.dir === 'above')).toBe(true);
  });
  it('skips periods without enough history', () => {
    const result = crossings([...flat(150), 120]);
    expect(result.map((c) => c.period)).not.toContain(200);
    expect(result.map((c) => c.period)).toContain(150);
  });
});

describe('smaPoint', () => {
  it('has null sma and distance without history', () => {
    const p = smaPoint(flat(150), 200);
    expect(p.sma).toBeNull();
    expect(p.distancePct).toBeNull();
  });
  it('computes distance to 1 decimal', () => {
    const p = smaPoint([...flat(19), 110], 20);
    expect(p.sma).toBe(100.5);
    expect(p.distancePct).toBe(9.5);
  });
});

describe('completeBars', () => {
  const bar = (date: string): DailyBar => ({ date, open: 1, high: 1, low: 1, close: 1 });
  const bars = [bar('2026-12-08'), bar('2026-12-07')];
  it('drops today bar before 30 minutes after the close', () => {
    const out = completeBars(bars, new Date('2026-12-08T19:00:00Z')); // 14:00 ET
    expect(out.map((b) => b.date)).toEqual(['2026-12-07']);
  });
  it('keeps today bar at 16:45 ET and sorts ascending', () => {
    const out = completeBars(bars, new Date('2026-12-08T21:45:00Z'));
    expect(out.map((b) => b.date)).toEqual(['2026-12-07', '2026-12-08']);
  });
});

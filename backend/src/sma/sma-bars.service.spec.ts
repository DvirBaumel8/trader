import { describe, expect, it, vi } from 'vitest';
import { SmaBarsService, expectedSession } from './sma-bars.service.js';
import type { DailyBar } from '../market-data/yahoo.client.js';

// 2026-12-08 is a Tuesday. 21:00Z = 16:00 ET (EST); 21:30Z = 16:30 ET.
const BEFORE_CLOSE = new Date('2026-12-08T18:00:00Z');
const AFTER_SETTLE = new Date('2026-12-08T21:45:00Z');

const bars = (dates: string[]): DailyBar[] =>
  dates.map((date, i) => ({ date, open: 1, high: 1, low: 1, close: 100 + i }));

describe('expectedSession', () => {
  it('weekday before close -> previous trading day', () => {
    expect(expectedSession(BEFORE_CLOSE)).toBe('2026-12-07');
  });
  it('within 30 minutes after close -> still previous day', () => {
    expect(expectedSession(new Date('2026-12-08T21:20:00Z'))).toBe('2026-12-07');
  });
  it('after close + 30 -> today', () => {
    expect(expectedSession(AFTER_SETTLE)).toBe('2026-12-08');
  });
  it('Monday 08:00 ET -> previous Friday', () => {
    expect(expectedSession(new Date('2026-12-07T13:00:00Z'))).toBe('2026-12-04');
  });
  it('day after Thanksgiving (early close 13:00 ET) at 13:45 ET -> that day', () => {
    expect(expectedSession(new Date('2026-11-27T18:45:00Z'))).toBe('2026-11-27');
  });
  it('market holiday weekday after close -> previous trading day', () => {
    expect(expectedSession(new Date('2026-12-25T23:00:00Z'))).toBe('2026-12-24');
  });
  it('Saturday -> Friday', () => {
    expect(expectedSession(new Date('2026-12-12T15:00:00Z'))).toBe('2026-12-11');
  });
});

describe('SmaBarsService', () => {
  it('returns one entry per symbol with the session date and closes', async () => {
    const yahoo = { dailyBars: vi.fn(async () => bars(['2026-12-04', '2026-12-07'])) };
    const svc = new SmaBarsService(yahoo as never);
    const out = await svc.closes(['AAA', 'BBB'], BEFORE_CLOSE);
    expect(out.size).toBe(2);
    expect(out.get('AAA')).toEqual({ sessionDate: '2026-12-07', closes: [100, 101] });
  });

  it('a failing symbol is null and not cached; others are fine', async () => {
    const yahoo = {
      dailyBars: vi.fn(async (s: string) => {
        if (s === 'BAD') throw new Error('boom');
        return bars(['2026-12-07']);
      }),
    };
    const svc = new SmaBarsService(yahoo as never);
    const out = await svc.closes(['OK', 'BAD'], BEFORE_CLOSE);
    expect(out.get('BAD')).toBeNull();
    expect(out.get('OK')).not.toBeNull();
    await svc.closes(['OK', 'BAD'], BEFORE_CLOSE);
    expect(yahoo.dailyBars.mock.calls.filter((c) => c[0] === 'BAD')).toHaveLength(2);
    expect(yahoo.dailyBars.mock.calls.filter((c) => c[0] === 'OK')).toHaveLength(1);
  });

  it('second call in the same session does not call Yahoo; a new expected session refetches', async () => {
    const yahoo = { dailyBars: vi.fn(async () => bars(['2026-12-07'])) };
    const svc = new SmaBarsService(yahoo as never);
    await svc.closes(['AAA'], BEFORE_CLOSE);
    await svc.closes(['AAA'], new Date('2026-12-08T19:00:00Z'));
    expect(yahoo.dailyBars).toHaveBeenCalledTimes(1);
    await svc.closes(['AAA'], AFTER_SETTLE);
    expect(yahoo.dailyBars).toHaveBeenCalledTimes(2);
  });

  it('does not cache a stale entry (late provider bar); refetches and returns the new session', async () => {
    const yahoo = {
      dailyBars: vi
        .fn()
        .mockResolvedValueOnce(bars(['2026-12-04']))
        .mockResolvedValueOnce(bars(['2026-12-04', '2026-12-07'])),
    };
    const svc = new SmaBarsService(yahoo as never);
    const first = await svc.closes(['AAA'], BEFORE_CLOSE);
    expect(first.get('AAA')?.sessionDate).toBe('2026-12-04');
    const second = await svc.closes(['AAA'], BEFORE_CLOSE);
    expect(yahoo.dailyBars).toHaveBeenCalledTimes(2);
    expect(second.get('AAA')?.sessionDate).toBe('2026-12-07');
  });

  it('fetches at most 5 symbols at a time', async () => {
    let active = 0;
    let peak = 0;
    const yahoo = {
      dailyBars: vi.fn(async () => {
        peak = Math.max(peak, ++active);
        await new Promise((r) => setTimeout(r, 5));
        active--;
        return bars(['2026-12-07']);
      }),
    };
    const svc = new SmaBarsService(yahoo as never);
    await svc.closes(Array.from({ length: 12 }, (_, i) => `S${i}`), BEFORE_CLOSE);
    expect(peak).toBeLessThanOrEqual(5);
  });

  it('a symbol with no complete bars is null', async () => {
    const yahoo = { dailyBars: vi.fn(async () => []) };
    const out = await new SmaBarsService(yahoo as never).closes(['AAA'], BEFORE_CLOSE);
    expect(out.get('AAA')).toBeNull();
  });
});

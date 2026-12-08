import { describe, expect, it } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { TickerListsController } from './ticker-lists.controller.js';

const NOW_SESSION = '2026-12-07';
const closesOf = (n: number, last = 100) => Array.from({ length: n }, (_, i) => (i === n - 1 ? last : 100));

function make(data: Record<string, { sessionDate: string; closes: number[] } | null>) {
  const lists = {
    symbolsFor: async () => Object.keys(data).map((symbol) => ({ symbol, name: `${symbol} Inc` })),
  };
  const sma = { closes: async () => new Map(Object.entries(data)) };
  return new TickerListsController(lists as never, sma as never);
}

describe('GET /lists/:id/sma', () => {
  it('splits above/below sorted by |distance| and reports missing symbols', async () => {
    const c = make({
      UP: { sessionDate: NOW_SESSION, closes: closesOf(30, 110) },
      DOWN: { sessionDate: NOW_SESSION, closes: closesOf(30, 90) },
      BIGDOWN: { sessionDate: NOW_SESSION, closes: closesOf(30, 70) },
      STALE: { sessionDate: '2026-12-04', closes: closesOf(30, 110) },
      SHORT: { sessionDate: NOW_SESSION, closes: closesOf(5, 110) },
      NONE: null,
    });
    const r = await c.sma('id', '20');
    expect(r.period).toBe(20);
    expect(r.sessionDate).toBe(NOW_SESSION);
    expect(r.above.map((x) => x.symbol)).toEqual(['UP']);
    expect(r.below.map((x) => x.symbol)).toEqual(['BIGDOWN', 'DOWN']);
    expect(r.missing.sort()).toEqual(['NONE', 'SHORT', 'STALE']);
    expect(r.above[0]).toMatchObject({ name: 'UP Inc', close: 110 });
  });

  it('rejects an unsupported period with 400', async () => {
    const c = make({});
    await expect(c.sma('id', '30')).rejects.toBeInstanceOf(BadRequestException);
    await expect(c.sma('id', undefined)).rejects.toBeInstanceOf(BadRequestException);
  });
});

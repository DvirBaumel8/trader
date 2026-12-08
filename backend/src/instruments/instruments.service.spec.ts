import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { InstrumentsService } from './instruments.service.js';
import type { Instrument } from './instrument.entity.js';

/** Yahoo knows the symbols in `known`; the repo starts with `stored`. */
function setup(known: Record<string, string>, stored: string[] = []) {
  const rows: Instrument[] = stored.map((symbol, i) => ({ id: `id${i}`, symbol, name: null, type: 'STOCK' }) as Instrument);
  const repo = {
    findOne: vi.fn(async ({ where }: { where: { symbol: string } }) => rows.find((r) => r.symbol === where.symbol) ?? null),
    create: vi.fn((x: Partial<Instrument>) => x),
    save: vi.fn(async (x: Instrument) => {
      const row = { ...x, id: `new-${x.symbol}` } as Instrument;
      rows.push(row);
      return row;
    }),
  };
  const lookup = vi.fn(async (s: string) => (known[s] ? { symbol: s, name: known[s] } : null));
  const svc = new InstrumentsService(repo as never, { lookup } as never);
  return { svc, lookup, repo };
}

describe('InstrumentsService.findOrCreate', () => {
  it('keeps a US ticker as typed', async () => {
    const { svc, lookup } = setup({ AAPL: 'Apple', 'AAPL.TA': 'Should not be used' });
    expect((await svc.findOrCreate('aapl')).symbol).toBe('AAPL');
    expect(lookup).toHaveBeenCalledTimes(1);
  });

  it('falls back to Tel Aviv (.TA) when the bare ticker is unknown', async () => {
    const { svc } = setup({ 'APLP.TA': 'Apollo Power Ltd.' });
    const row = await svc.findOrCreate('APLP');
    expect(row.symbol).toBe('APLP.TA');
    expect(row.name).toBe('Apollo Power Ltd.');
  });

  it('reuses a stored .TA instrument without asking Yahoo again', async () => {
    const { svc, lookup } = setup({}, ['APLP.TA']);
    expect((await svc.findOrCreate('aplp')).symbol).toBe('APLP.TA');
    expect(lookup).toHaveBeenCalledTimes(1); // only the bare US lookup
  });

  it('does not add .TA to a symbol that already has a suffix', async () => {
    const { svc, lookup } = setup({});
    await expect(svc.findOrCreate('BRK.B')).rejects.toBeInstanceOf(NotFoundException);
    expect(lookup).toHaveBeenCalledTimes(1);
  });

  it('still answers not found when neither exists', async () => {
    const { svc } = setup({});
    await expect(svc.findOrCreate('ZZZZ')).rejects.toBeInstanceOf(NotFoundException);
  });
});

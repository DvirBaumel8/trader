import { describe, expect, it } from 'vitest';
import { buildMessage, type ListCrossings } from './message.js';
import type { Cross } from '../sma/sma.js';

const up = (period: Cross['period'], slope: Cross['slope'], distancePct: number): Cross => ({
  period,
  dir: 'above',
  slope,
  distancePct,
});
const down = (period: Cross['period'], slope: Cross['slope'], distancePct: number): Cross => ({
  period,
  dir: 'below',
  slope,
  distancePct,
});

describe('buildMessage', () => {
  it('builds the exact copy for the example lists', () => {
    const lists: ListCrossings[] = [
      {
        list: 'Tech',
        items: [
          { symbol: 'AAPL', crosses: [up(50, 'up', 1.2), up(150, 'flat', 0.4)] },
          { symbol: 'MSFT', crosses: [down(20, 'down', -0.8), down(100, null, -0.1)] },
        ],
      },
      { list: 'Empty', items: [] },
      { list: 'Other', items: [{ symbol: 'KO', crosses: [up(200, null, 2)] }] },
    ];
    expect(buildMessage('Dvir', '2026-12-07', lists, ['X', 'Y'])).toEqual([
      [
        'Good morning Dvir 👋 Crossings on Mon 7 Dec:',
        '',
        'Tech',
        'AAPL ⬆️ crossed above SMA 50 (rising, +1.2%), SMA 150 (flat, +0.4%)',
        'MSFT ⬇️ fell below SMA 20 (falling, -0.8%), SMA 100 (-0.1%)',
        '',
        'Other',
        'KO ⬆️ crossed above SMA 200 (+2.0%)',
        '',
        'Could not load: X, Y',
      ].join('\n'),
    ]);
  });

  it('says nothing crossed', () => {
    expect(buildMessage('Dvir', '2026-12-07', [], [])).toEqual([
      'Good morning Dvir, no crossings on Mon 7 Dec.',
    ]);
    expect(buildMessage('Dvir', '2026-12-07', [{ list: 'A', items: [] }], ['Z'])).toEqual([
      'Good morning Dvir, no crossings on Mon 7 Dec.\n\nCould not load: Z',
    ]);
  });

  it('splits long output between lines, each part <= 1000 chars', () => {
    const items = Array.from({ length: 60 }, (_, i) => ({
      symbol: `SYM${i}`,
      crosses: [up(50, 'up', 1.2), up(150, 'flat', 0.4)],
    }));
    const parts = buildMessage('Dvir', '2026-12-07', [{ list: 'Big', items }], ['Q']);
    expect(parts.length).toBeGreaterThan(1);
    const all = parts.join('\n');
    for (const p of parts) {
      expect(p.length).toBeLessThanOrEqual(1000);
      expect(p).toBe(p.trim());
      for (const line of p.split('\n')) {
        expect(line === '' || /^(Good morning|Big$|SYM\d+ ⬆️ crossed above SMA 50 \(rising, \+1\.2%\), SMA 150 \(flat, \+0\.4%\)$|Could not load: Q$)/.test(line)).toBe(true);
      }
    }
    for (let i = 0; i < 60; i++) expect(all).toContain(`SYM${i} ⬆️`);
    expect(all.endsWith('Could not load: Q')).toBe(true);
  });

  it('writes two lines when a ticker crosses above and below the same day', () => {
    const lists: ListCrossings[] = [
      { list: 'A', items: [{ symbol: 'ZZ', crosses: [up(50, 'up', 1.2), down(20, 'down', -0.5)] }] },
    ];
    const [msg] = buildMessage('D', '2026-12-07', lists, []);
    expect(msg).toContain('ZZ ⬆️ crossed above SMA 50 (rising, +1.2%)\nZZ ⬇️ fell below SMA 20 (falling, -0.5%)');
  });
});

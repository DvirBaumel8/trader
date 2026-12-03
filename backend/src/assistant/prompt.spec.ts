import { describe, expect, it } from 'vitest';
import { buildPrompt } from './prompt.js';
import { etDate } from '../earnings/week.js';

describe('buildPrompt', () => {
  it('carries the date, holdings (symbols only), watchlist and the message verbatim', () => {
    expect(
      buildPrompt({
        message: 'מה דעתך על החשיפה שלי לשבבים?',
        date: '2026-10-28',
        holdings: ['AMZN', 'AVGO', 'TSLA'],
        watchlist: ['AMD', 'NVDA'],
      }),
    ).toBe(
      [
        'תאריך: 28 באוקטובר 2026 (שעון ניו יורק)',
        '',
        'ההחזקות שלי: AMZN, AVGO, TSLA',
        'רשימת המעקב שלי: AMD, NVDA',
        '',
        'השאלה שלי:',
        'מה דעתך על החשיפה שלי לשבבים?',
        '',
        'נא לענות בעברית.',
      ].join('\n'),
    );
  });

  it('says there are none for empty lists', () => {
    const text = buildPrompt({ message: 'hi', date: '2026-10-28', holdings: [], watchlist: [] });
    expect(text).toContain('ההחזקות שלי: אין');
    expect(text).toContain('רשימת המעקב שלי: אין');
  });

  it('formats the date as given (the New York day, not UTC)', () => {
    const text = buildPrompt({ message: 'hi', date: etDate(new Date('2026-10-29T00:30:00Z')), holdings: [], watchlist: [] });
    expect(text.split('\n')[0]).toBe('תאריך: 28 באוקטובר 2026 (שעון ניו יורק)');
  });
});

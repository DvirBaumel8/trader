import { etDate } from '../earnings/week.js';
import { closeMinutes, etMinutes } from '../market-data/session.js';
import type { DailyBar } from '../market-data/yahoo.client.js';

export const SMA_PERIODS = [20, 50, 100, 150, 200] as const;
export type SmaPeriod = (typeof SMA_PERIODS)[number];
export type Slope = 'up' | 'flat' | 'down';

const SLOPE_SESSIONS = 20;
const SLOPE_THRESHOLD_PCT = 1;

const round1 = (n: number): number => Math.round(n * 10) / 10 || 0;

/** Bars sorted by date; today's bar is dropped until 30 minutes after the close. */
export function completeBars(bars: DailyBar[], now: Date): DailyBar[] {
  const today = etDate(now);
  const sorted = [...bars].sort((a, b) => a.date.localeCompare(b.date));
  return sorted.filter(
    (b) => b.date !== today || etMinutes(now) >= closeMinutes(b.date) + 30,
  );
}

/** Mean of closes[index-period+1..index]; null if there is not enough history. */
export function smaAt(closes: number[], period: number, index: number): number | null {
  if (index < period - 1 || index >= closes.length) return null;
  let sum = 0;
  for (let i = index - period + 1; i <= index; i++) sum += closes[i];
  return sum / period;
}

/** SMA direction: change of the SMA over the last 20 sessions (about a month); within ±1% is flat. */
export function slopeOf(
  closes: number[],
  period: number,
): { slope: Slope | null; slopePct: number | null } {
  const last = closes.length - 1;
  const now = smaAt(closes, period, last);
  const before = smaAt(closes, period, last - SLOPE_SESSIONS);
  if (now === null || before === null) return { slope: null, slopePct: null };
  const pct = ((now - before) / before) * 100;
  const slope: Slope =
    pct > SLOPE_THRESHOLD_PCT ? 'up' : pct < -SLOPE_THRESHOLD_PCT ? 'down' : 'flat';
  return { slope, slopePct: round1(pct) };
}

export interface SmaPoint {
  close: number;
  sma: number | null;
  distancePct: number | null;
  slope: Slope | null;
  slopePct: number | null;
}

export function smaPoint(closes: number[], period: number): SmaPoint {
  const close = closes[closes.length - 1];
  const sma = smaAt(closes, period, closes.length - 1);
  const distancePct = sma === null ? null : round1(((close - sma) / sma) * 100);
  return { close, sma, distancePct, ...slopeOf(closes, period) };
}

export type Cross = {
  period: SmaPeriod;
  dir: 'above' | 'below';
  slope: Slope | null;
  distancePct: number;
};

/** Periods whose SMA the last close crossed (compared with the close before). */
export function crossings(closes: number[]): Cross[] {
  const t = closes.length - 1;
  const out: Cross[] = [];
  for (const period of SMA_PERIODS) {
    const smaNow = smaAt(closes, period, t);
    const smaPrev = smaAt(closes, period, t - 1);
    if (smaNow === null || smaPrev === null) continue;
    const dir =
      closes[t - 1] <= smaPrev && closes[t] > smaNow
        ? 'above'
        : closes[t - 1] >= smaPrev && closes[t] < smaNow
          ? 'below'
          : null;
    if (!dir) continue;
    out.push({
      period,
      dir,
      slope: slopeOf(closes, period).slope,
      distancePct: round1(((closes[t] - smaNow) / smaNow) * 100),
    });
  }
  return out;
}

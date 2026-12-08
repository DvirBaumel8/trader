import { Injectable } from '@nestjs/common';
import { etDate } from '../earnings/week.js';
import { closeMinutes, etMinutes, isTradingDay, previousTradingDay } from '../market-data/session.js';
import { YahooClient } from '../market-data/yahoo.client.js';
import { completeBars } from './sma.js';

const LOOKBACK_DAYS = 420;
const CONCURRENCY = 5;
const SETTLE_MINUTES = 30;

export interface SmaCloses {
  sessionDate: string;
  closes: number[];
}

/** Newest trading day whose close + 30 minutes has passed at `now`. */
export function expectedSession(now: Date): string {
  const today = etDate(now);
  if (isTradingDay(today) && etMinutes(now) >= closeMinutes(today) + SETTLE_MINUTES) return today;
  return previousTradingDay(today);
}

/**
 * Complete daily closes per symbol. Cached per (symbol, expected session), so a
 * fetch happens exactly when a new session should exist. Failures are null and
 * never cached.
 */
@Injectable()
export class SmaBarsService {
  private readonly cache = new Map<string, SmaCloses | null>();

  constructor(private readonly yahoo: YahooClient) {}

  async closes(symbols: string[], now = new Date()): Promise<Map<string, SmaCloses | null>> {
    const unique = [...new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean))];
    const session = expectedSession(now);
    const out = new Map<string, SmaCloses | null>();
    let next = 0;
    const worker = async () => {
      while (next < unique.length) {
        const symbol = unique[next++];
        out.set(symbol, await this.one(symbol, session, now));
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, unique.length) }, worker));
    return new Map(unique.map((s) => [s, out.get(s) ?? null]));
  }

  private async one(symbol: string, session: string, now: Date): Promise<SmaCloses | null> {
    const key = `${symbol}|${session}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    try {
      const from = new Date(now.getTime() - LOOKBACK_DAYS * 86_400_000);
      const bars = completeBars(await this.yahoo.dailyBars(symbol, from), now);
      if (bars.length === 0) return null;
      const value = { sessionDate: bars[bars.length - 1].date, closes: bars.map((b) => b.close) };
      // A late provider bar: return what we have, but retry on the next call.
      if (value.sessionDate !== session) return value;
      this.cache.set(key, value);
      // Old sessions' entries for this symbol are dead weight.
      for (const k of this.cache.keys()) if (k.startsWith(`${symbol}|`) && k !== key) this.cache.delete(k);
      return value;
    } catch {
      return null;
    }
  }
}

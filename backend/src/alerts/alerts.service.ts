import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TickerListsService } from '../ticker-lists/ticker-lists.service.js';
import { UsersService } from '../users/users.service.js';
import { SmaBarsService } from '../sma/sma-bars.service.js';
import { crossings } from '../sma/sma.js';
import { AlertRun } from './alert-run.entity.js';
import { CallMeBotClient } from './callmebot.client.js';
import { buildMessage, type ListCrossings } from './message.js';

export type RunResult = {
  result: 'skipped' | 'already-sent' | 'sent' | 'failed' | 'empty';
  sessionDate?: string;
};

/** Mon-Fri 10:15-10:59 in Israel. */
function inIsraelWindow(now: Date): boolean {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jerusalem',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  if (['Sat', 'Sun'].includes(get('weekday'))) return false;
  const minutes = Number(get('hour')) * 60 + Number(get('minute'));
  return minutes >= 10 * 60 + 15 && minutes <= 10 * 60 + 59;
}

const short = (e: unknown): string =>
  (e instanceof Error ? e.message : 'send failed').slice(0, 200);

@Injectable()
export class AlertsService {
  private readonly log = new Logger('Alerts');

  constructor(
    @InjectRepository(AlertRun) private readonly runs: Repository<AlertRun>,
    private readonly lists: TickerListsService,
    private readonly users: UsersService,
    private readonly bars: SmaBarsService,
    private readonly client: CallMeBotClient,
  ) {}

  async run(now = new Date()): Promise<RunResult> {
    if (!inIsraelWindow(now)) return { result: 'skipped' };

    const spy = (await this.bars.closes(['SPY'], now)).get('SPY') ?? null;
    if (!spy) {
      this.log.warn('SPY bars unavailable; nothing written');
      return { result: 'failed' };
    }
    const sessionDate = spy.sessionDate;

    // Claim the session first so a concurrent call sees the row and backs off.
    const inserted: unknown[] = await this.runs.query(
      `INSERT INTO sma_alert_runs ("sessionDate", "sentAt", status, detail)
       VALUES ($1, $2, 'failed', 'sending') ON CONFLICT DO NOTHING RETURNING "sessionDate"`,
      [sessionDate, now],
    );
    if (inserted.length === 0) {
      // Take over only a failed row with nothing delivered, or a crashed 'sending' one.
      const taken: unknown[] = await this.runs.query(
        `UPDATE sma_alert_runs SET "sentAt" = $2, status = 'failed', detail = 'sending'
         WHERE "sessionDate" = $1 AND status = 'failed' AND (
           (COALESCE(detail, '') <> 'sending' AND COALESCE(detail, '') NOT LIKE 'partial%')
           OR (detail = 'sending' AND "sentAt" < $2::timestamptz - interval '10 minutes')
         ) RETURNING "sessionDate"`,
        [sessionDate, now],
      );
      if (taken.length === 0) return { result: 'already-sent', sessionDate };
    }

    const finish = async (result: RunResult['result'], detail: string | null): Promise<RunResult> => {
      await this.runs.update({ sessionDate }, { status: result === 'sent' ? 'sent' : result === 'empty' ? 'empty' : 'failed', detail });
      return { result, sessionDate };
    };

    let delivered = 0;
    let total = 0;
    try {
      if (!process.env.CALLMEBOT_PHONE || !process.env.CALLMEBOT_APIKEY) {
        return await finish('failed', 'callmebot not configured');
      }
      const parts = await this.compose(sessionDate, now);
      if (!parts) return await finish('empty', null);
      total = parts.length;
      for (const part of parts) {
        try {
          await this.client.send(part);
        } catch {
          await this.client.send(part); // one retry
        }
        delivered++;
      }
      return await finish('sent', null);
    } catch (e) {
      // Some parts already reached WhatsApp: never retry, or they would be sent twice.
      const detail =
        delivered > 0 ? `partial: sent ${delivered} of ${total}: ${short(e)}`.slice(0, 200) : short(e);
      this.log.warn(`morning run failed: ${detail}`);
      return await finish('failed', detail);
    }
  }

  /** The message parts for one session, or null when no list has a ticker. */
  private async compose(sessionDate: string, now: Date): Promise<string[] | null> {
    const user = await this.users.ensureDefaultUser();
    const lists = await this.lists.allForUser(user.id);
    const symbols = [...new Set(lists.flatMap((l) => l.symbols.map((s) => s.symbol.toUpperCase())))];
    if (symbols.length === 0) return null;
    const data = await this.bars.closes(symbols, now);
    const failed: string[] = [];
    const grouped: ListCrossings[] = lists.map((l) => ({
      list: l.name,
      items: l.symbols.flatMap(({ symbol }) => {
        const d = data.get(symbol.toUpperCase());
        if (!d || d.sessionDate !== sessionDate) {
          if (!failed.includes(symbol)) failed.push(symbol);
          return [];
        }
        const crosses = crossings(d.closes);
        return crosses.length ? [{ symbol, crosses }] : [];
      }),
    }));
    const name = process.env.ALERT_NAME || 'there';
    return buildMessage(name, sessionDate, grouped, failed);
  }

  /**
   * Sends today's message now, for the owner to check the setup: no time
   * window, no once-per-session guard, nothing written, so the real morning
   * run is unaffected. The first part is marked as a test.
   */
  async test(now = new Date()): Promise<RunResult & { detail?: string }> {
    if (!process.env.CALLMEBOT_PHONE || !process.env.CALLMEBOT_APIKEY) {
      return { result: 'failed', detail: 'callmebot not configured' };
    }
    const spy = (await this.bars.closes(['SPY'], now)).get('SPY') ?? null;
    if (!spy) return { result: 'failed', detail: 'SPY bars unavailable' };
    const parts = await this.compose(spy.sessionDate, now);
    if (!parts) return { result: 'empty', sessionDate: spy.sessionDate };
    try {
      for (const [i, part] of parts.entries()) await this.client.send(i === 0 ? `🧪 TEST\n${part}` : part);
    } catch (e) {
      return { result: 'failed', sessionDate: spy.sessionDate, detail: short(e) };
    }
    return { result: 'sent', sessionDate: spy.sessionDate };
  }
}

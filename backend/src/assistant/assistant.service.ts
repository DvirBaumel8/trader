import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { partitionKnown } from '../lists/symbols.js';
import { etDate } from '../earnings/week.js';
import { buildPrompt } from './prompt.js';
import { ROUTER_SCHEMA, ROUTER_SYSTEM, toIntent, type RouterIntent } from './router.js';
import { LlmClient, LlmRateLimitError } from '../llm/llm.client.js';
import { HoldingsService } from '../holdings/holdings.service.js';
import { WatchlistService } from '../watchlist/watchlist.service.js';
import { InstrumentsService } from '../instruments/instruments.service.js';

export type AssistantReply =
  | { kind: 'done'; message: string }
  | { kind: 'prompt'; text: string; note?: string }
  | { kind: 'error'; message: string };

export const ROUTER_TIMEOUT_MS = 5000;
export const FALLBACK_NOTE = 'לא הצלחתי להבין את זה אוטומטית — הנה פרומפט במקום.';
export const RATE_LIMIT_MESSAGE = 'המכסה החינמית של Gemini נגמרה — אפשר לנסות שוב בעוד דקה.';

/** Labels of the reply lines; each line reads "label: SYM, SYM". */
const L = {
  added: 'נוספו',
  alreadyHeld: 'כבר בהחזקות',
  notFound: 'לא נמצאו',
  soldMoved: 'נמכרו והועברו לרשימת המעקב',
  soldFull: 'נמכרו (רשימת המעקב מלאה, לא נוספו)',
  notHeld: 'לא בהחזקות',
  watching: 'במעקב',
  alreadyWatching: 'כבר במעקב',
  watchlistFull: 'רשימת המעקב מלאה, לא נוספו',
  stopped: 'הוסרו מהמעקב',
  notOnWatchlist: 'לא ברשימת המעקב',
};

type Groups = [label: string, symbols: string[]][];

const summary = (groups: Groups) =>
  groups.filter(([, s]) => s.length > 0).map(([label, s]) => `${label}: ${s.join(', ')}`).join('\n');

@Injectable()
export class AssistantService {
  private readonly logger = new Logger(AssistantService.name);

  constructor(
    private readonly holdings: HoldingsService,
    private readonly watchlist: WatchlistService,
    private readonly instruments: InstrumentsService,
    private readonly llm: LlmClient,
  ) {}

  async handle(text: string, now: Date = new Date()): Promise<AssistantReply> {
    const message = text.trim();
    if (!this.llm.isConfigured()) return this.prompt(message, now, FALLBACK_NOTE);
    let raw: unknown;
    try {
      raw = await this.llm.generateJson({ system: ROUTER_SYSTEM, user: message, schema: ROUTER_SCHEMA, timeoutMs: ROUTER_TIMEOUT_MS });
    } catch (err) {
      if (err instanceof LlmRateLimitError) {
        this.logger.warn(`router rate limited: ${err.message}`);
        return { kind: 'error', message: RATE_LIMIT_MESSAGE };
      }
      this.logger.warn(`router call failed: ${(err as Error).message}`);
      return this.prompt(message, now, FALLBACK_NOTE);
    }
    const intent = toIntent(raw, message);
    if (intent.kind === 'none') return this.prompt(message, now);
    try {
      return { kind: 'done', message: await this.execute(intent) };
    } catch (err) {
      // Anything unexpected (e.g. a DB error) may have struck after part of
      // the batch was written; say so instead of a bare 500.
      this.logger.error(`assistant execute failed: ${(err as Error).message}`, (err as Error).stack);
      return { kind: 'error', message: 'משהו השתבש באמצע — כדאי לבדוק את ההחזקות ואת רשימת המעקב לפני שליחה חוזרת.' };
    }
  }

  private async execute(intent: Exclude<RouterIntent, { kind: 'none' }>): Promise<string> {
    const { symbols, rejected } = intent;
    switch (intent.kind) {
      case 'buy': {
        const { known, notFound: unknown } = await partitionKnown(this.instruments, symbols);
        const added: string[] = [];
        const already: string[] = [];
        for (const s of known) {
          if (await this.holdings.has(s)) already.push(s);
          else added.push((await this.holdings.add(s)).symbol);
        }
        return summary([[L.added, added], [L.alreadyHeld, already], [L.notFound, [...unknown, ...rejected]]]);
      }
      case 'sell': {
        const moved: string[] = [];
        const full: string[] = [];
        const notHeld: string[] = [];
        for (const s of symbols) {
          if (!(await this.holdings.remove(s))) { notHeld.push(s); continue; }
          try {
            await this.watchlist.add(s);
            moved.push(s);
          } catch (err) {
            if (err instanceof BadRequestException) full.push(s);
            else throw err;
          }
        }
        return summary([[L.soldMoved, moved], [L.soldFull, full], [L.notHeld, notHeld], [L.notFound, rejected]]);
      }
      case 'watch': {
        const watching: string[] = [];
        const already: string[] = [];
        const full: string[] = [];
        const unknown: string[] = [];
        for (const s of symbols) {
          try {
            const res = await this.watchlist.add(s);
            (res.added ? watching : already).push(res.symbol);
          } catch (err) {
            if (err instanceof NotFoundException) unknown.push(s);
            else if (err instanceof BadRequestException) full.push(s);
            else throw err;
          }
        }
        return summary([[L.watching, watching], [L.alreadyWatching, already], [L.watchlistFull, full], [L.notFound, [...unknown, ...rejected]]]);
      }
      case 'unwatch': {
        const stopped: string[] = [];
        const notOn: string[] = [];
        for (const s of symbols) ((await this.watchlist.remove(s)) ? stopped : notOn).push(s);
        return summary([[L.stopped, stopped], [L.notOnWatchlist, notOn], [L.notFound, rejected]]);
      }
    }
  }

  private async prompt(message: string, now: Date, note?: string): Promise<AssistantReply> {
    const text = buildPrompt({
      message,
      date: etDate(now),
      holdings: (await this.holdings.list()).map((h) => h.symbol),
      watchlist: (await this.watchlist.list()).map((w) => w.symbol),
    });
    return note ? { kind: 'prompt', text, note } : { kind: 'prompt', text };
  }
}

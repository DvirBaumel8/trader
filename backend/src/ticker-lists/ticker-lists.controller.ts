import {
  BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query,
} from '@nestjs/common';
import { SmaBarsService } from '../sma/sma-bars.service.js';
import { SMA_PERIODS, SmaPeriod, Slope, smaPoint } from '../sma/sma.js';
import { TickerListsService } from './ticker-lists.service.js';
import { ListNameDto, OrderIdsDto } from './dto.js';
import { AddSymbolsDto } from '../lists/add-symbols.dto.js';
import { OrderSymbolsDto } from '../lists/order.dto.js';

/** A malformed id is just a list that does not exist. */
const listId = () =>
  new ParseUUIDPipe({ exceptionFactory: () => new NotFoundException('הרשימה לא נמצאה') });

/** `BOLT.TA` trades in Tel Aviv; a symbol without a suffix trades in the US. */
const marketOf = (symbol: string) => symbol.toUpperCase().split('.')[1] ?? 'US';

export interface SmaRow {
  symbol: string;
  name: string | null;
  close: number;
  sma: number;
  distancePct: number;
  slope: Slope | null;
  slopePct: number | null;
}

export interface SmaView {
  period: SmaPeriod;
  sessionDate: string | null;
  above: SmaRow[];
  below: SmaRow[];
  missing: string[];
}

@Controller('lists')
export class TickerListsController {
  constructor(
    private readonly lists: TickerListsService,
    private readonly smaBars: SmaBarsService,
  ) {}

  @Get()
  all() {
    return this.lists.all();
  }

  @Post()
  create(@Body() body: ListNameDto) {
    return this.lists.create(body.name);
  }

  /** Declared before the ':id' routes. */
  @Put('order')
  reorder(@Body() body: OrderIdsDto) {
    return this.lists.reorder(body.ids);
  }

  @Patch(':id')
  rename(@Param('id', listId()) id: string, @Body() body: ListNameDto) {
    return this.lists.rename(id, body.name);
  }

  @Delete(':id')
  async remove(@Param('id', listId()) id: string) {
    await this.lists.remove(id);
    return { ok: true };
  }

  @Get(':id/sma')
  async sma(@Param('id', listId()) id: string, @Query('period') periodRaw?: string): Promise<SmaView> {
    const period = Number(periodRaw);
    if (!(SMA_PERIODS as readonly number[]).includes(period)) {
      throw new BadRequestException('תקופת SMA לא נתמכת');
    }
    const items = await this.lists.symbolsFor(id);
    const data = await this.smaBars.closes(items.map((i) => i.symbol));
    // Markets close on different holidays, so "latest" is judged inside each one.
    const latest = new Map<string, string>();
    for (const [symbol, d] of data) {
      const market = marketOf(symbol);
      if (d && d.sessionDate > (latest.get(market) ?? '')) latest.set(market, d.sessionDate);
    }
    const sessionDate = [...latest.values()].sort().at(-1) ?? null;
    const above: SmaRow[] = [];
    const below: SmaRow[] = [];
    const missing: string[] = [];
    for (const { symbol, name } of items) {
      const d = data.get(symbol.toUpperCase());
      if (!d || d.sessionDate !== latest.get(marketOf(symbol))) {
        missing.push(symbol);
        continue;
      }
      const p = smaPoint(d.closes, period);
      if (p.sma === null || p.distancePct === null) {
        missing.push(symbol);
        continue;
      }
      const row: SmaRow = {
        symbol, name, close: p.close, sma: p.sma, distancePct: p.distancePct, slope: p.slope, slopePct: p.slopePct,
      };
      (p.distancePct >= 0 ? above : below).push(row);
    }
    const byDistance = (a: SmaRow, b: SmaRow) => Math.abs(b.distancePct) - Math.abs(a.distancePct);
    above.sort(byDistance);
    below.sort(byDistance);
    return { period: period as SmaPeriod, sessionDate, above, below, missing };
  }

  @Post(':id/items')
  addItems(@Param('id', listId()) id: string, @Body() body: AddSymbolsDto) {
    return this.lists.addItems(id, body.symbols);
  }

  /** Declared before ':id/items/:symbol'. */
  @Put(':id/items/order')
  reorderItems(@Param('id', listId()) id: string, @Body() body: OrderSymbolsDto) {
    return this.lists.reorderItems(id, body.symbols);
  }

  @Delete(':id/items/:symbol')
  async removeItem(@Param('id', listId()) id: string, @Param('symbol') symbol: string) {
    await this.lists.removeItem(id, symbol);
    return { ok: true };
  }
}

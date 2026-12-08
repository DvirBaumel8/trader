import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { TickerList } from './ticker-list.entity.js';
import { TickerListItem } from './ticker-list-item.entity.js';
import { Instrument } from '../instruments/instrument.entity.js';
import { InstrumentsService } from '../instruments/instruments.service.js';
import { reorderSymbols } from '../lists/order.js';
import { normalizeSymbols, partitionKnown } from '../lists/symbols.js';
import { UsersService } from '../users/users.service.js';

export const LISTS_LIMIT = 20;
export const LIST_ITEMS_LIMIT = 50;

export interface TickerListSymbol {
  symbol: string;
  name: string | null;
}

export interface TickerListRow {
  id: string;
  name: string;
  symbols: TickerListSymbol[];
}

const NOT_FOUND = 'הרשימה לא נמצאה';
const DUPLICATE = 'כבר יש רשימה בשם הזה';

@Injectable()
export class TickerListsService {
  constructor(
    @InjectRepository(TickerList) private readonly lists: Repository<TickerList>,
    @InjectRepository(TickerListItem) private readonly items: Repository<TickerListItem>,
    @InjectRepository(Instrument) private readonly instruments: Repository<Instrument>,
    private readonly instrumentsService: InstrumentsService,
    private readonly users: UsersService,
  ) {}

  async all(): Promise<TickerListRow[]> {
    const user = await this.users.currentUser();
    return this.allForUser(user.id);
  }

  /** Every list of one user with its symbols; for jobs that run without a request. */
  async allForUser(userId: string): Promise<TickerListRow[]> {
    const lists = await this.orderedLists(userId);
    if (lists.length === 0) return [];
    const items = await this.items.find({ where: { listId: In(lists.map((l) => l.id)) } });
    const instruments = await this.instruments.find({
      where: { id: In([...new Set(items.map((i) => i.instrumentId))]) },
    });
    const byId = new Map(instruments.map((i) => [i.id, i]));
    return lists.map((l) => ({
      id: l.id,
      name: l.name,
      symbols: items
        .filter((i) => i.listId === l.id)
        .map((i) => ({ i, ins: byId.get(i.instrumentId) }))
        .map(({ i, ins }) => ({ position: i.position, symbol: ins?.symbol ?? 'UNKNOWN', name: ins?.name ?? null }))
        .sort((a, b) => a.position - b.position || a.symbol.localeCompare(b.symbol))
        .map(({ symbol, name }) => ({ symbol, name })),
    }));
  }

  async create(name: string): Promise<TickerListRow> {
    const user = await this.users.currentUser();
    const clean = name.trim();
    const count = await this.lists.count({ where: { userId: user.id } });
    if (count >= LISTS_LIMIT) throw new BadRequestException(`אפשר עד ${LISTS_LIMIT} רשימות`);
    await this.assertNameFree(user.id, clean);
    const saved = await this.lists.save(
      this.lists.create({ userId: user.id, name: clean, position: count }),
    );
    return { id: saved.id, name: saved.name, symbols: [] };
  }

  async rename(id: string, name: string): Promise<{ id: string; name: string }> {
    const list = await this.owned(id);
    const clean = name.trim();
    if (clean !== list.name) await this.assertNameFree(list.userId, clean, list.id);
    list.name = clean;
    await this.lists.save(list);
    return { id: list.id, name: list.name };
  }

  async remove(id: string): Promise<void> {
    const list = await this.owned(id);
    await this.items.delete({ listId: list.id });
    await this.lists.delete({ id: list.id });
  }

  /** Requested ids first (in the order given), the rest keep their order. Unknown id → 400. */
  async reorder(ids: string[]): Promise<{ id: string; name: string }[]> {
    const user = await this.users.currentUser();
    const lists = await this.orderedLists(user.id);
    const known = new Set(lists.map((l) => l.id));
    const listed: string[] = [];
    for (const id of ids) {
      if (!known.has(id)) throw new BadRequestException(`רשימה לא מוכרת בסדר: ${id}`);
      if (!listed.includes(id)) listed.push(id);
    }
    const next = [...listed, ...lists.map((l) => l.id).filter((id) => !listed.includes(id))];
    const positionOf = new Map(next.map((id, idx) => [id, idx]));
    for (const l of lists) l.position = positionOf.get(l.id) ?? l.position;
    await this.lists.save(lists);
    return next.map((id) => ({ id, name: lists.find((l) => l.id === id)!.name }));
  }

  async symbolsFor(id: string): Promise<TickerListSymbol[]> {
    const list = await this.owned(id);
    return this.symbolsOf(list.id);
  }

  async addItems(
    id: string,
    raw: string[],
  ): Promise<{ added: string[]; already: string[]; notFound: string[]; full: string[] }> {
    const list = await this.owned(id);
    const { known, notFound } = await partitionKnown(this.instrumentsService, normalizeSymbols(raw));
    const added: string[] = [];
    const already: string[] = [];
    const full: string[] = [];
    const existing = await this.items.find({ where: { listId: list.id } });
    let count = existing.length;
    let nextPosition = existing.reduce((max, r) => Math.max(max, r.position), -1) + 1;
    for (const symbol of known) {
      const instrument = await this.instrumentsService.findOrCreate(symbol);
      if (existing.some((e) => e.instrumentId === instrument.id)) {
        already.push(symbol);
      } else if (count >= LIST_ITEMS_LIMIT) {
        full.push(symbol);
      } else {
        await this.items.save(
          this.items.create({ listId: list.id, instrumentId: instrument.id, position: nextPosition++ }),
        );
        count++;
        added.push(symbol);
      }
    }
    return { added, already, notFound, full };
  }

  async removeItem(id: string, symbol: string): Promise<void> {
    const list = await this.owned(id);
    const upper = symbol.trim().replace(/\$/g, '').toUpperCase();
    const instrument = await this.instruments.findOne({ where: { symbol: upper } });
    const row = instrument
      ? await this.items.findOne({ where: { listId: list.id, instrumentId: instrument.id } })
      : null;
    if (!row) throw new NotFoundException(`${upper} לא ברשימה`);
    await this.items.delete({ listId: list.id, instrumentId: row.instrumentId });
  }

  /** Same semantics as the holdings reorder: listed first, others keep order, unknown → 400. */
  async reorderItems(id: string, symbols: string[]): Promise<TickerListSymbol[]> {
    const list = await this.owned(id);
    const current = await this.symbolsOf(list.id);
    const next = reorderSymbols(current.map((s) => s.symbol), symbols);
    const rows = await this.items.find({ where: { listId: list.id } });
    const instruments = await this.instruments.find({ where: { id: In(rows.map((r) => r.instrumentId)) } });
    const symbolById = new Map(instruments.map((i) => [i.id, i.symbol]));
    const positionOf = new Map(next.map((s, idx) => [s, idx]));
    for (const r of rows) r.position = positionOf.get(symbolById.get(r.instrumentId) ?? '') ?? r.position;
    await this.items.save(rows);
    return this.symbolsOf(list.id);
  }

  private async symbolsOf(listId: string): Promise<TickerListSymbol[]> {
    const rows = await this.items.find({ where: { listId } });
    if (rows.length === 0) return [];
    const instruments = await this.instruments.find({ where: { id: In(rows.map((r) => r.instrumentId)) } });
    const byId = new Map(instruments.map((i) => [i.id, i]));
    return rows
      .map((r) => ({ position: r.position, symbol: byId.get(r.instrumentId)?.symbol ?? 'UNKNOWN', name: byId.get(r.instrumentId)?.name ?? null }))
      .sort((a, b) => a.position - b.position || a.symbol.localeCompare(b.symbol))
      .map(({ symbol, name }) => ({ symbol, name }));
  }

  private async orderedLists(userId: string): Promise<TickerList[]> {
    const lists = await this.lists.find({ where: { userId } });
    return lists.sort(
      (a, b) =>
        a.position - b.position ||
        (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0) ||
        a.name.localeCompare(b.name),
    );
  }

  /** The current user's list, or 404 (also for another user's list). */
  private async owned(id: string): Promise<TickerList> {
    const user = await this.users.currentUser();
    const list = await this.lists.findOne({ where: { id, userId: user.id } });
    if (!list) throw new NotFoundException(NOT_FOUND);
    return list;
  }

  private async assertNameFree(userId: string, name: string, exceptId?: string): Promise<void> {
    const same = await this.lists.findOne({ where: { userId, name } });
    if (same && same.id !== exceptId) throw new ConflictException(DUPLICATE);
  }
}

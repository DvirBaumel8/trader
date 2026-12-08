import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { TickerListsService, LISTS_LIMIT, LIST_ITEMS_LIMIT } from './ticker-lists.service.js';

interface ListRow { id: string; userId: string; name: string; position: number }
interface ItemRow { listId: string; instrumentId: string; position: number }

function setup(userId = 'u1') {
  const instruments = new Map<string, { id: string; symbol: string; name: string }>();
  const idFor = (symbol: string) => {
    if (!instruments.has(symbol)) instruments.set(symbol, { id: `i-${symbol}`, symbol, name: `${symbol} Inc` });
    return instruments.get(symbol)!;
  };
  let seq = 0;
  const lists: ListRow[] = [];
  const items: ItemRow[] = [];
  const match = (row: Record<string, unknown>, where: Record<string, unknown>) =>
    Object.entries(where).every(([k, v]) =>
      v && typeof v === 'object' && 'value' in (v as object) ? (v as { value: unknown[] }).value.includes(row[k]) : row[k] === v);
  const listsRepo = {
    find: async ({ where }: { where: Record<string, unknown> }) => lists.filter((r) => match(r as never, where)).map((r) => ({ ...r })),
    findOne: async ({ where }: { where: Record<string, unknown> }) => {
      const hit = lists.find((r) => match(r as never, where));
      return hit ? { ...hit } : null;
    },
    count: async ({ where }: { where: Record<string, unknown> }) => lists.filter((r) => match(r as never, where)).length,
    create: (r: Partial<ListRow>) => r as ListRow,
    save: async (r: ListRow | ListRow[]) => {
      for (const x of Array.isArray(r) ? r : [r]) {
        const hit = lists.find((y) => y.id === x.id);
        if (hit) Object.assign(hit, x);
        else {
          x.id = `l${seq++}`;
          lists.push({ ...x });
        }
      }
      return r;
    },
    delete: async (where: Record<string, unknown>) => {
      for (let i = lists.length - 1; i >= 0; i--) if (match(lists[i] as never, where)) lists.splice(i, 1);
    },
  };
  const itemsRepo = {
    find: async ({ where }: { where: Record<string, unknown> }) => items.filter((r) => match(r as never, where)).map((r) => ({ ...r })),
    findOne: async ({ where }: { where: Record<string, unknown> }) => {
      const hit = items.find((r) => match(r as never, where));
      return hit ? { ...hit } : null;
    },
    count: async ({ where }: { where: Record<string, unknown> }) => items.filter((r) => match(r as never, where)).length,
    create: (r: Partial<ItemRow>) => r as ItemRow,
    save: async (r: ItemRow | ItemRow[]) => {
      for (const x of Array.isArray(r) ? r : [r]) {
        const hit = items.find((y) => y.listId === x.listId && y.instrumentId === x.instrumentId);
        if (hit) Object.assign(hit, x);
        else items.push({ ...x });
      }
      return r;
    },
    delete: async (where: Record<string, unknown>) => {
      for (let i = items.length - 1; i >= 0; i--) if (match(items[i] as never, where)) items.splice(i, 1);
    },
  };
  const instrumentsRepo = {
    find: async ({ where }: { where: Record<string, unknown> }) =>
      [...instruments.values()].filter((i) => match(i as never, where)),
    findOne: async ({ where }: { where: Record<string, unknown> }) =>
      [...instruments.values()].find((i) => match(i as never, where)) ?? null,
  };
  const instrumentsService = {
    findOrCreate: async (s: string) => {
      if (s === 'ZZZZ') throw new NotFoundException('unknown');
      return idFor(s);
    },
  };
  const current = { id: userId };
  const users = { currentUser: async () => current };
  const service = new TickerListsService(
    listsRepo as never, itemsRepo as never, instrumentsRepo as never, instrumentsService as never, users as never,
  );
  return { service, lists, items, current };
}

describe('TickerListsService', () => {
  it('returns lists in creation order', async () => {
    const { service } = setup();
    await service.create('Tech');
    await service.create('Energy');
    expect((await service.all()).map((l) => l.name)).toEqual(['Tech', 'Energy']);
  });

  it('trims names and rejects a duplicate with 409', async () => {
    const { service } = setup();
    await service.create(' Tech ');
    await expect(service.create('Tech')).rejects.toThrow(ConflictException);
    await service.create('Energy');
    await expect(service.rename((await service.all())[1].id, 'Tech')).rejects.toThrow(ConflictException);
  });

  it('rejects the 21st list with 400', async () => {
    const { service } = setup();
    for (let i = 0; i < LISTS_LIMIT; i++) await service.create(`L${i}`);
    await expect(service.create('extra')).rejects.toThrow(BadRequestException);
  });

  it('adds symbols, reporting added / already / notFound', async () => {
    const { service } = setup();
    const { id } = await service.create('Tech');
    expect(await service.addItems(id, ['tsm', '$nvda', 'ZZZZ'])).toEqual({
      added: ['TSM', 'NVDA'], already: [], notFound: ['ZZZZ'], full: [],
    });
    const again = await service.addItems(id, ['TSM']);
    expect(again.already).toEqual(['TSM']);
    expect((await service.symbolsFor(id)).map((s) => s.symbol)).toEqual(['TSM', 'NVDA']);
  });

  it('puts the 51st ticker in full', async () => {
    const { service } = setup();
    const { id } = await service.create('Big');
    const syms = Array.from({ length: LIST_ITEMS_LIMIT }, (_, i) => `A${i}`);
    await service.addItems(id, syms);
    const r = await service.addItems(id, ['EXTRA']);
    expect(r.full).toEqual(['EXTRA']);
    expect(r.added).toEqual([]);
  });

  it('removes a list with its items', async () => {
    const { service, items, lists } = setup();
    const { id } = await service.create('Tech');
    await service.addItems(id, ['TSM']);
    await service.remove(id);
    expect(lists).toHaveLength(0);
    expect(items).toHaveLength(0);
  });

  it('reorders lists, unknown id is 400', async () => {
    const { service } = setup();
    const a = await service.create('A');
    const b = await service.create('B');
    const c = await service.create('C');
    expect((await service.reorder([c.id, a.id])).map((l) => l.name)).toEqual(['C', 'A', 'B']);
    await expect(service.reorder([b.id, 'nope'])).rejects.toThrow(BadRequestException);
  });

  it('removes and reorders items', async () => {
    const { service } = setup();
    const { id } = await service.create('Tech');
    await service.addItems(id, ['A', 'B', 'C']);
    await service.reorderItems(id, ['C']);
    expect((await service.symbolsFor(id)).map((s) => s.symbol)).toEqual(['C', 'A', 'B']);
    await service.removeItem(id, 'a');
    expect((await service.symbolsFor(id)).map((s) => s.symbol)).toEqual(['C', 'B']);
    await expect(service.removeItem(id, 'A')).rejects.toThrow(NotFoundException);
  });

  it("hides another user's list (404)", async () => {
    const { service, current } = setup('u1');
    const { id } = await service.create('Mine');
    await service.addItems(id, ['TSM']);
    current.id = 'u2';
    expect(await service.all()).toEqual([]);
    await expect(service.symbolsFor(id)).rejects.toThrow(NotFoundException);
    await expect(service.rename(id, 'X')).rejects.toThrow(NotFoundException);
    await expect(service.remove(id)).rejects.toThrow(NotFoundException);
    await expect(service.addItems(id, ['AAPL'])).rejects.toThrow(NotFoundException);
    await expect(service.removeItem(id, 'TSM')).rejects.toThrow(NotFoundException);
    await expect(service.reorderItems(id, ['TSM'])).rejects.toThrow(NotFoundException);
    expect((await service.allForUser('u1'))[0].symbols.map((s) => s.symbol)).toEqual(['TSM']);
  });
});

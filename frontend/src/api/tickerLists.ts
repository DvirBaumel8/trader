import { useQuery } from '@tanstack/react-query';
import { api } from './client';

export interface ListSymbol {
  symbol: string;
  name: string | null;
}
export interface TickerListRow {
  id: string;
  name: string;
  symbols: ListSymbol[];
}
export interface SmaRow {
  symbol: string;
  name: string | null;
  close: number;
  sma: number;
  distancePct: number;
  slope: 'up' | 'flat' | 'down' | null;
  slopePct: number | null;
}
export interface ListSma {
  period: number;
  sessionDate: string | null;
  above: SmaRow[];
  below: SmaRow[];
  missing: string[];
}
export interface AddToListResult {
  added: string[];
  already: string[];
  notFound: string[];
  full: string[];
}

export const LISTS_KEY = ['ticker-lists'] as const;
export const SMA_PERIODS = [20, 50, 100, 150, 200] as const;

export const useTickerLists = () =>
  useQuery({ queryKey: LISTS_KEY, queryFn: () => api<TickerListRow[]>('/lists') });

export const useListSma = (id: string | null, period: number) =>
  useQuery({
    queryKey: [...LISTS_KEY, id, 'sma', period],
    queryFn: () => api<ListSma>(`/lists/${encodeURIComponent(id!)}/sma?period=${period}`),
    enabled: id !== null,
  });

const enc = (s: string) => encodeURIComponent(s.trim().toUpperCase());
const body = (b: unknown) => JSON.stringify(b);

export const createList = (name: string) => api<TickerListRow>('/lists', { method: 'POST', body: body({ name }) });
export const renameList = (id: string, name: string) =>
  api(`/lists/${encodeURIComponent(id)}`, { method: 'PATCH', body: body({ name }) });
export const deleteList = (id: string) => api(`/lists/${encodeURIComponent(id)}`, { method: 'DELETE' });
export const addToList = (id: string, symbols: string[]) =>
  api<AddToListResult>(`/lists/${encodeURIComponent(id)}/items`, { method: 'POST', body: body({ symbols }) });
export const removeFromList = (id: string, symbol: string) =>
  api(`/lists/${encodeURIComponent(id)}/items/${enc(symbol)}`, { method: 'DELETE' });
export const reorderList = (id: string, symbols: string[]) =>
  api(`/lists/${encodeURIComponent(id)}/items/order`, { method: 'PUT', body: body({ symbols }) });

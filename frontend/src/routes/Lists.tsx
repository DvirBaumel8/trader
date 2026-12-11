import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '../components/ui/Button';
import { EditModeToggle } from '../components/ui/EditModeToggle';
import { inputClasses } from '../components/ui/inputClasses';
import { ReorderableList } from '../components/ReorderableList';
import { fmtMove } from '../components/MoveColumns';
import { TickerLink } from '../components/TickerLink';
import { useKnowledgeSymbols } from '../api/knowledge';
import { parseTickers, summarize } from '../lib/tickers';
import { usePersistentState } from '../lib/persistentState';
import {
  LISTS_KEY,
  SMA_PERIODS,
  addToList,
  createList,
  deleteList,
  removeFromList,
  renameList,
  reorderList,
  useListSma,
  useTickerLists,
  type ListSymbol,
  type SmaRow,
  type TickerListRow,
} from '../api/tickerLists';

const pct = fmtMove;
const ARROW = { up: '↗', flat: '→', down: '↘' } as const;
const SLOPE_TONE = { up: 'text-up', flat: 'text-muted', down: 'text-down' } as const;

/** Ticker | price | distance from the line | the line's 10-day direction. */
const GRID = 'grid grid-cols-[minmax(0,1fr)_4.5rem_4.5rem_3.5rem] items-center gap-2';

function SmaItem({ row, hasGraph }: { row: SmaRow; hasGraph: boolean }) {
  const tone = row.slope ? SLOPE_TONE[row.slope] : 'text-muted';
  return (
    <li data-testid={`sma-${row.symbol}`} className={`${GRID} py-2 text-sm`}>
      <TickerLink symbol={row.symbol} hasGraph={hasGraph} className="-my-1 font-medium" />
      <span dir="ltr" className="text-end tabular-nums">{row.close.toFixed(2)}</span>
      <span dir="ltr" className={`text-end tabular-nums ${row.distancePct >= 0 ? 'text-up' : 'text-down'}`}>
        {pct(row.distancePct)}
      </span>
      <span dir="ltr" className={`text-end tabular-nums ${tone}`}>
        {row.slope ? ARROW[row.slope] : '—'}
      </span>
    </li>
  );
}

export type ListSortKey = 'ticker' | 'price' | 'distance' | 'slope';
export interface ListSort {
  key: ListSortKey;
  dir: 'asc' | 'desc';
}

/** Tap cycle: first direction, then the other, then back to the default order (null). */
export function nextListSort(current: ListSort | null, key: ListSortKey): ListSort | null {
  const first = key === 'ticker' ? 'asc' : 'desc';
  if (!current || current.key !== key) return { key, dir: first };
  if (current.dir === first) return { key, dir: first === 'asc' ? 'desc' : 'asc' };
  return null;
}

/** Display-only ordering; missing values last; ties by symbol. */
export function sortSmaRows(rows: SmaRow[], sort: ListSort | null): SmaRow[] {
  if (!sort) return rows;
  const sign = sort.dir === 'asc' ? 1 : -1;
  const value = (r: SmaRow): number | null =>
    sort.key === 'price' ? r.close : sort.key === 'distance' ? r.distancePct : r.slopePct;
  return [...rows].sort((a, b) => {
    if (sort.key === 'ticker') return sign * a.symbol.localeCompare(b.symbol);
    const va = value(a);
    const vb = value(b);
    if (va === null && vb !== null) return 1;
    if (vb === null && va !== null) return -1;
    if (va !== null && vb !== null && va !== vb) return sign * (va - vb);
    return a.symbol.localeCompare(b.symbol);
  });
}

function HeaderCell({
  label,
  col,
  sort,
  onSort,
  end,
}: {
  label: string;
  col: ListSortKey;
  sort: ListSort | null;
  onSort: (key: ListSortKey) => void;
  end?: boolean;
}) {
  const active = sort?.key === col ? sort.dir : null;
  return (
    <button
      type="button"
      onClick={() => onSort(col)}
      aria-sort={active === 'asc' ? 'ascending' : active === 'desc' ? 'descending' : 'none'}
      aria-label={`מיון לפי ${label}${active ? `, ${active === 'asc' ? 'עולה' : 'יורד'}` : ''}`}
      className={`${end ? 'text-end' : 'text-start'} ${active ? 'text-text' : ''}`}
    >
      {label}
      {active && <span aria-hidden="true"> {active === 'asc' ? '▲' : '▼'}</span>}
    </button>
  );
}

function Section({
  title,
  rows,
  knowledge,
  sort,
  onSort,
}: {
  title: string;
  rows: SmaRow[];
  knowledge: { has: (s: string) => boolean };
  sort: ListSort | null;
  onSort: (key: ListSortKey) => void;
}) {
  if (rows.length === 0) return <h2 className="text-sm font-semibold">{title}</h2>;
  return (
    <div className="space-y-1">
      <h2 className="text-sm font-semibold">{title}</h2>
      <div className={`${GRID} border-b border-border pb-1 text-xs text-muted`}>
        <HeaderCell label="טיקר" col="ticker" sort={sort} onSort={onSort} />
        <HeaderCell label="מחיר" col="price" sort={sort} onSort={onSort} end />
        <HeaderCell label="מרחק מהקו" col="distance" sort={sort} onSort={onSort} end />
        <HeaderCell label="כיוון הקו" col="slope" sort={sort} onSort={onSort} end />
      </div>
      <ul className="divide-y divide-border">
        {sortSmaRows(rows, sort).map((r) => (
          <SmaItem key={r.symbol} row={r} hasGraph={knowledge.has(r.symbol)} />
        ))}
      </ul>
    </div>
  );
}

export function Lists() {
  const queryClient = useQueryClient();
  const { data: lists, isLoading, isError } = useTickerLists();
  const [selectedId, setSelectedId] = usePersistentState<string | null>('lists.selected', null, Infinity);
  const [storedPeriod, setPeriod] = usePersistentState<number>('lists.smaPeriod', 50, Infinity);
  const period = (SMA_PERIODS as readonly number[]).includes(storedPeriod) ? storedPeriod : 50;
  const [sort, setSort] = usePersistentState<ListSort | null>('lists.sort', null, Infinity);
  const onSort = (key: ListSortKey) => setSort(nextListSort(sort, key));
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const [nameMode, setNameMode] = useState<'new' | 'rename' | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [symbol, setSymbol] = useState('');
  const [result, setResult] = useState('');
  const knowledge = useKnowledgeSymbols();

  const selected: TickerListRow | undefined = lists?.find((l) => l.id === selectedId) ?? lists?.[0];
  const hasItems = !!selected && selected.symbols.length > 0;
  const sma = useListSma(selected && hasItems ? selected.id : null, period);
  const refresh = () => queryClient.invalidateQueries({ queryKey: LISTS_KEY });

  const create = useMutation({
    mutationFn: (name: string) => createList(name),
    onSuccess: (row) => {
      setSelectedId(row.id);
      setNameMode(null);
      void refresh();
    },
  });
  const rename = useMutation({
    mutationFn: (name: string) => renameList(selected!.id, name),
    onSuccess: () => {
      setNameMode(null);
      void refresh();
    },
  });
  const del = useMutation({
    mutationFn: () => deleteList(selected!.id),
    onSuccess: () => {
      setConfirmDelete(false);
      setSelectedId(null);
      void refresh();
    },
    onError: () => setConfirmDelete(false),
  });
  const add = useMutation({
    mutationFn: (symbols: string[]) => addToList(selected!.id, symbols),
    onMutate: () => setResult(''),
    onSuccess: (r) => {
      setSymbol('');
      setResult(
        summarize([['נוספו', r.added], ['כבר ברשימה', r.already], ['לא נמצאו', r.notFound], ['הרשימה מלאה', r.full]]),
      );
      void refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (s: string) => removeFromList(selected!.id, s),
    onSuccess: () => {
      setConfirming(null);
      void refresh();
    },
    onError: () => setConfirming(null),
  });
  // Add to the target first: if that fails the ticker stays where it was.
  const move = useMutation({
    mutationFn: async ({ symbol: s, to }: { symbol: string; to: TickerListRow }) => {
      const r = await addToList(to.id, [s]);
      if (r.full.length) throw new Error(`הרשימה ${to.name} מלאה`);
      if (r.notFound.length) throw new Error(`לא הצלחתי להוסיף את ${s} ל${to.name}`);
      await removeFromList(selected!.id, s);
    },
    onSuccess: () => {
      setMoving(null);
      void refresh();
    },
    onError: () => {
      setMoving(null);
      void refresh();
    },
  });
  const reorder = useMutation({
    mutationFn: (next: ListSymbol[]) => reorderList(selected!.id, next.map((r) => r.symbol)),
    onMutate: async (next) => {
      await queryClient.cancelQueries({ queryKey: LISTS_KEY });
      const previous = queryClient.getQueryData<TickerListRow[]>(LISTS_KEY);
      queryClient.setQueryData<TickerListRow[]>(LISTS_KEY, (old) =>
        old?.map((l) => (l.id === selected!.id ? { ...l, symbols: next } : l)),
      );
      return { previous };
    },
    onError: (_e, _n, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(LISTS_KEY, ctx.previous);
    },
    onSettled: () => void refresh(),
  });

  const others = lists?.filter((l) => l.id !== selected?.id) ?? [];
  const tickers = parseTickers(symbol);
  const canAdd = tickers.length > 0 && !add.isPending;
  const openName = (mode: 'new' | 'rename') => {
    create.reset();
    rename.reset();
    setNameMode(mode);
    setNameDraft(mode === 'rename' ? (selected?.name ?? '') : '');
  };
  const submitName = () => {
    const name = nameDraft.trim();
    if (!name) return;
    if (nameMode === 'new') create.mutate(name);
    else rename.mutate(name);
  };
  const nameError = (nameMode === 'new' ? create.error : rename.error) as Error | null;

  return (
    <section className="space-y-4">
      <div className="sticky top-[env(safe-area-inset-top)] z-20 -mx-4 flex items-center justify-between bg-surface-0/95 px-4 py-2 backdrop-blur">
        <h1 className="text-lg font-semibold">רשימות</h1>
        {selected && (
          <EditModeToggle
            on={editing}
            onChange={(next) => {
              setEditing(next);
              setConfirming(null);
              setMoving(null);
              setConfirmDelete(false);
              setNameMode(null);
            }}
            noun="רשימה"
          />
        )}
      </div>

      {isLoading && <p className="text-sm text-muted">טוען…</p>}
      {isError && <p className="text-sm text-down">לא הצלחתי לטעון את הרשימות.</p>}

      {selected && (
        <div role="tablist" aria-label="רשימות" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          {lists!.map((l) => {
            const on = l.id === selected.id;
            return (
              <button
                key={l.id}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => {
                  setSelectedId(l.id);
                  setMoving(null);
                  setEditing(false);
                  setConfirmDelete(false);
                  setNameMode(null);
                  setResult('');
                }}
                className={`shrink-0 whitespace-nowrap rounded-lg border px-3 py-1.5 text-sm ${
                  on ? 'border-accent/40 bg-accent/10 text-accent' : 'border-border text-muted'
                }`}
              >
                {l.name}
              </button>
            );
          })}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {(editing || !selected) && (
          <Button className="shrink-0 whitespace-nowrap" onClick={() => openName('new')}>רשימה חדשה</Button>
        )}
        {selected && editing && (
          <>
            <Button className="shrink-0 whitespace-nowrap" onClick={() => openName('rename')}>שנה שם</Button>
            {!confirmDelete ? (
              <Button className="shrink-0 whitespace-nowrap" onClick={() => setConfirmDelete(true)}>מחק רשימה</Button>
            ) : (
              <>
                <Button variant="danger" className="shrink-0 whitespace-nowrap" aria-label="אישור מחיקה" onClick={() => del.mutate()}>
                  למחוק את {selected.name}?
                </Button>
                <Button className="shrink-0 whitespace-nowrap" onClick={() => setConfirmDelete(false)}>ביטול</Button>
              </>
            )}
          </>
        )}
      </div>
      {del.isError && <p className="text-sm text-down">{(del.error as Error).message}</p>}

      {nameMode && (
        <div className="flex gap-2">
          <input
            className={inputClasses('md')}
            placeholder="שם הרשימה"
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
          />
          <Button variant="accent" className="shrink-0 whitespace-nowrap" disabled={!nameDraft.trim()} onClick={submitName}>
            {nameMode === 'new' ? 'צור' : 'שמור'}
          </Button>
          <Button className="shrink-0 whitespace-nowrap" onClick={() => setNameMode(null)}>ביטול</Button>
        </div>
      )}
      {nameMode && nameError && <p className="text-sm text-down">{nameError.message}</p>}

      {lists && lists.length === 0 && <p className="text-sm text-muted">עוד אין רשימות. צור רשימה ראשונה.</p>}

      {selected && (
        <>
          <div className="flex gap-2">
            <input
              className={inputClasses('md', 'uppercase placeholder:normal-case')}
              placeholder="טיקרים — למשל GSIT, LMND NVDA"
              value={symbol}
              autoCapitalize="characters"
              autoCorrect="off"
              onChange={(e) => setSymbol(e.target.value)}
            />
            <Button variant="accent" className="shrink-0 whitespace-nowrap" disabled={!canAdd} onClick={() => add.mutate(tickers)}>
              הוסף
            </Button>
          </div>
          {result && <p className="text-sm text-muted">{result}</p>}
          {add.isError && <p className="text-sm text-down">{(add.error as Error).message}</p>}

          {!hasItems && <p className="text-sm text-muted">הוסף טיקרים לרשימה.</p>}

          {hasItems && editing && (
            <ReorderableList
              rows={selected.symbols}
              editing
              testIdPrefix="list-item"
              onReorder={(next) => reorder.mutate(next)}
              renderRow={(h) => (
                <>
                  <span className="font-medium">{h.symbol}</span>
                  <span className="min-w-0 flex-1 truncate text-sm text-muted">{h.name}</span>
                  {moving === h.symbol ? (
                    <>
                      {others.map((l) => (
                        <Button
                          key={l.id}
                          variant="accent"
                          className="shrink-0 whitespace-nowrap"
                          disabled={move.isPending}
                          onClick={() => move.mutate({ symbol: h.symbol, to: l })}
                        >
                          ל{l.name}
                        </Button>
                      ))}
                      <Button className="shrink-0 whitespace-nowrap" onClick={() => setMoving(null)}>ביטול</Button>
                    </>
                  ) : (
                    <>
                      {others.length > 0 && confirming !== h.symbol && (
                        <Button
                          className="shrink-0 whitespace-nowrap"
                          onClick={() => {
                            setConfirming(null);
                            setMoving(h.symbol);
                          }}
                        >
                          העבר
                        </Button>
                      )}
                      {confirming !== h.symbol ? (
                        <Button className="shrink-0 whitespace-nowrap" onClick={() => setConfirming(h.symbol)}>הסר</Button>
                      ) : (
                        <Button variant="danger" className="shrink-0 whitespace-nowrap" aria-label="אישור הסרה" onClick={() => remove.mutate(h.symbol)}>
                          הסר {h.symbol}
                        </Button>
                      )}
                    </>
                  )}
                </>
              )}
            />
          )}
          {reorder.isError && <p className="text-sm text-down">{(reorder.error as Error).message}</p>}
          {remove.isError && <p className="text-sm text-down">{(remove.error as Error).message}</p>}
          {move.isError && <p className="text-sm text-down">{(move.error as Error).message}</p>}

          {hasItems && !editing && (
            <>
              <div className="flex gap-2" role="group" aria-label="תקופת SMA">
                {SMA_PERIODS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={p === period}
                    onClick={() => setPeriod(p)}
                    className={`rounded-lg border px-3 py-1 text-sm tabular-nums ${
                      p === period ? 'border-accent/40 bg-accent/10 text-accent' : 'border-border text-muted'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
              <p className="text-xs text-muted">
                מרחק מהקו: כמה המחיר רחוק מ-SMA {period}. כיוון הקו: האם ה-SMA עצמו עולה ↗, שטוח → או יורד ↘ ב-20 ימי המסחר האחרונים (שינוי של פחות מ-1% נחשב שטוח).
              </p>
              {sma.isLoading && <p className="text-sm text-muted">טוען…</p>}
              {sma.isError && <p className="text-sm text-down">{(sma.error as Error).message}</p>}
              {sma.data && (
                <div className="space-y-4">
                  <Section title={`מעל SMA ${period} (${sma.data.above.length})`} rows={sma.data.above} knowledge={knowledge} sort={sort} onSort={onSort} />
                  <Section title={`מתחת ל-SMA ${period} (${sma.data.below.length})`} rows={sma.data.below} knowledge={knowledge} sort={sort} onSort={onSort} />
                  {sma.data.missing.length > 0 && (
                    <p className="text-xs text-muted">אין נתונים: {sma.data.missing.join(', ')}</p>
                  )}
                </div>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}

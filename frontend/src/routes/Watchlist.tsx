import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '../components/ui/Button';
import { EditModeToggle } from '../components/ui/EditModeToggle';
import { inputClasses } from '../components/ui/inputClasses';
import { type WatchRow, WATCHLIST_KEY, reorderWatchlist, addWatches, removeWatch, useWatchlist } from '../api/lists';
import { ReorderableList } from '../components/ReorderableList';
import { useListOrder } from '../lib/useListOrder';
import { parseTickers, summarize } from '../lib/tickers';
import { usePersistentState } from '../lib/persistentState';
import { nextSort, sortRows, type SortState } from '../lib/sortRows';
import { useMoves } from '../api/moves';
import { TickerLink } from '../components/TickerLink';
import { useKnowledgeSymbols } from '../api/knowledge';
import { AtrToggle, MoveCells, MovesHeader, moveTone, toneClass } from '../components/MoveColumns';

export function Watchlist() {
  const queryClient = useQueryClient();
  const { data, isLoading, isError } = useWatchlist();
  const [symbol, setSymbol] = useState('');
  const [editing, setEditing] = useState(false);
  const [showAtr, setShowAtr] = usePersistentState<boolean>('trader.watchlist.atr.v1', false, Infinity);
  const moves = useMoves((data ?? []).map((r) => r.symbol), showAtr);
  const [sort, setSort] = usePersistentState<SortState | null>('trader.watchlist.sort.v1', null, Infinity);
  const moveOf = (sym: string) => moves.data?.find((m) => m.symbol === sym);
  const knowledge = useKnowledgeSymbols();
  const [confirming, setConfirming] = useState<string | null>(null);
  // A saved ATR/Today sort waits for the numbers: until they arrive (or if they fail) the list stays in My order.
  const activeSort = showAtr && !editing && sort && (sort.key === 'ticker' || moves.data) ? sort : null;
  const shownRows = sortRows(data ?? [], activeSort, moves.data);
  const order = useListOrder<WatchRow>(WATCHLIST_KEY, reorderWatchlist);
  const refresh = () => queryClient.invalidateQueries({ queryKey: WATCHLIST_KEY });

  const [result, setResult] = useState('');
  const add = useMutation({
    mutationFn: (symbols: string[]) => addWatches(symbols),
    onMutate: () => setResult(''),
    onSuccess: (r) => {
      setSymbol('');
      setResult(
        summarize([
          ['נוספו', r.added],
          ['כבר במעקב', r.already],
          ['רשימת המעקב מלאה', r.full],
          ['לא נמצאו', r.notFound],
        ]),
      );
      void refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (s: string) => removeWatch(s),
    onSuccess: () => {
      setConfirming(null);
      void refresh();
    },
    onError: () => setConfirming(null),
  });

  const tickers = parseTickers(symbol);
  const canAdd = tickers.length > 0 && !add.isPending;

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold">רשימת מעקב</h1>
        <div className="flex items-center gap-2">
          <AtrToggle on={showAtr} onChange={setShowAtr} />
          <EditModeToggle on={editing} onChange={(next) => {
              setEditing(next);
              if (next && sort) setSort(null);
              if (!next) setConfirming(null);
            }} noun="רשימת המעקב" />
        </div>
      </div>

      <div className="flex gap-2">
        <input
          className={inputClasses('md', 'uppercase placeholder:normal-case')}
          dir="auto"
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

      {isLoading && <p className="text-sm text-muted">טוען…</p>}
      {isError && <p className="text-sm text-down">לא הצלחתי לטעון את רשימת המעקב שלך.</p>}
      {data && data.length === 0 && (
        <p className="text-sm text-muted">אין עדיין מניות במעקב. כתוב בצ׳אט “תעקוב אחרי NVDA” או הוסף למעלה.</p>
      )}

      {showAtr && !editing && data && data.length > 0 && <MovesHeader moves={moves.data} sort={activeSort} onSort={(k) => setSort(nextSort(sort, k))} />}
      <ReorderableList
        rows={shownRows}
        editing={editing}
        testIdPrefix="watch"
        onReorder={order.reorder}
        renderRow={(w) => (
          <>
            {editing ? (
              <span className="font-medium">{w.symbol}</span>
            ) : (
              <TickerLink
                symbol={w.symbol}
                hasGraph={knowledge.has(w.symbol)}
                className={`-my-1 font-medium ${toneClass(showAtr ? moveTone(moveOf(w.symbol)) : null)}`.trim()}
              />
            )}
            <span className="min-w-0 flex-1 truncate text-sm text-muted">{w.name}</span>
            {showAtr && !editing && <MoveCells symbol={w.symbol} move={moveOf(w.symbol)} />}
            {editing && confirming !== w.symbol && <Button className="shrink-0 whitespace-nowrap" onClick={() => setConfirming(w.symbol)}>הסר</Button>}
            {editing && confirming === w.symbol && (
              <Button variant="danger" className="shrink-0 whitespace-nowrap" aria-label="אישור הסרה" onClick={() => remove.mutate(w.symbol)}>
                הסר {w.symbol}
              </Button>
            )}
          </>
        )}
      />
      {order.error && <p className="text-sm text-down">{order.error}</p>}
      {remove.isError && <p className="text-sm text-down">{(remove.error as Error).message}</p>}
    </section>
  );
}

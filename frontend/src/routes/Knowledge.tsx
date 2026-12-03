import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useKnowledgeList } from '../api/knowledge';
import { etDate } from '../lib/dates';

export function Knowledge() {
  const { data, isLoading, isError } = useKnowledgeList();
  const [query, setQuery] = useState('');

  const rows = (data ?? []).filter((r) => r.symbol.includes(query));

  return (
    <section className="space-y-4">
      <h1 className="text-lg font-semibold">ידע</h1>
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value.toUpperCase())}
        placeholder="חיפוש טיקרים"
        aria-label="חיפוש טיקרים"
        autoCapitalize="characters"
        className="w-full rounded-lg border border-border bg-surface-1 px-3 py-2 text-sm"
      />
      {isLoading && (
        <div data-testid="know-skeleton" className="space-y-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-12 animate-pulse rounded-lg bg-surface-1" />
          ))}
        </div>
      )}
      {isError && <p className="text-sm text-down">לא הצלחתי לטעון את הידע כרגע.</p>}
      {data && data.length === 0 && (
        <p className="text-sm text-muted">
          עדיין אין ידע — בקש מ-Claude להתחיל אחד, למשל &quot;start NVIDIA&quot;.
        </p>
      )}
      {data && data.length > 0 && rows.length === 0 && (
        <p className="text-sm text-muted">אין טיקרים תואמים.</p>
      )}
      <ul className="divide-y divide-border">
        {rows.map((r) => (
          <li key={r.symbol}>
            <Link
              to={`/knowledge/${encodeURIComponent(r.symbol)}`}
              data-testid={`know-row-${r.symbol}`}
              className="flex items-center gap-3 py-3"
            >
              <span className="w-20 font-medium">{r.symbol}</span>
              {r.hasNew && <span role="img" aria-label="חדש" className="h-2 w-2 rounded-full bg-accent" />}
              <span className="ms-auto text-sm text-muted">
                {r.nodeCount === 1 ? 'צומת אחד' : `${r.nodeCount} צמתים`}
              </span>
              <span className="text-sm text-muted">עודכן {etDate(r.updatedAt)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

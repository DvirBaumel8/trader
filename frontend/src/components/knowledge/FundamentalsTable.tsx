import { ApiError } from '../../api/client';
import { useFundamentals, type Fundamentals } from '../../api/knowledge';
import { etDate } from '../../lib/dates';
import { DASH, formatEps, formatMoney } from '../../lib/money';

const MINUS = '−';

const reportDate = new Intl.DateTimeFormat('he-IL', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'America/New_York',
});

function formatYoY(n: number): string {
  const r = Math.round(n);
  return `${r < 0 ? MINUS : '+'}${Math.abs(r)}%`;
}

/** Green on a beat, red on a miss; the backend's surprise % carries the direction (null or 0: plain). */
function tone(surprisePct: number | null): string {
  if (surprisePct === null || surprisePct === 0) return '';
  return surprisePct > 0 ? 'text-up' : 'text-down';
}

function Line({ name, children, className = '' }: { name: string; children: React.ReactNode; className?: string }) {
  return (
    <div className="whitespace-nowrap">
      <span className="me-1 text-[10px] uppercase text-muted">{name}</span>
      <span dir="ltr" className={className}>
        {children}
      </span>
    </div>
  );
}

function Table({ data }: { data: Fundamentals }) {
  const { next, quarters } = data;
  const money = (n: number | null) => formatMoney(n, data.currency);
  return (
    <div data-testid="fundamentals" className="space-y-3 text-sm">
      <table className="w-full table-fixed border-collapse tabular-nums">
        <colgroup>
          <col className="w-[34%]" />
          <col className="w-[33%]" />
          <col className="w-[33%]" />
        </colgroup>
        <thead>
          <tr className="text-start text-xs font-medium uppercase tracking-wide text-muted">
            <th className="pb-1 font-medium">דוח</th>
            <th className="pb-1 font-medium">צפי</th>
            <th className="pb-1 font-medium">בפועל</th>
          </tr>
        </thead>
        <tbody>
          {next && (
            <tr data-testid="fundamentals-next" className="border-t border-border align-top">
              <td className="py-1.5 pe-1">
                <div>{next.reportAt ? reportDate.format(new Date(next.reportAt)) : DASH}</div>
                <div className="text-xs text-muted">{next.label ?? DASH}</div>
              </td>
              <td className="py-1.5 pe-1">
                <Line name="EPS">{formatEps(next.epsEstimate)}</Line>
                <Line name="הכנסות">{money(next.revenueEstimate)}</Line>
              </td>
              <td className="py-1.5" />
            </tr>
          )}
          {quarters.map((q) => (
            <tr key={q.periodEnd} data-testid={`fundamentals-q-${q.periodEnd}`} className="border-t border-border align-top">
              <td className="py-1.5 pe-1">
                <div>{q.reportedAt ? reportDate.format(new Date(q.reportedAt)) : DASH}</div>
                <div className="text-xs text-muted">{q.label}</div>
              </td>
              <td className="py-1.5 pe-1">
                <Line name="EPS">{formatEps(q.epsEstimate)}</Line>
                <Line name="הכנסות">{money(q.revenueEstimate)}</Line>
              </td>
              <td className="py-1.5">
                <Line name="EPS" className={tone(q.epsSurprisePct)}>
                  {formatEps(q.eps)}
                </Line>
                <Line name="הכנסות" className={tone(q.revenueSurprisePct)}>
                  {money(q.revenue)}
                </Line>
                {q.revenueYoY !== null && <div className="text-[11px] text-muted"><span dir="ltr">{formatYoY(q.revenueYoY)}</span> מול אשתקד</div>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {quarters.length > 0 && (
        <div>
          <h3 className="mb-1 text-xs font-medium uppercase tracking-wide text-muted">תזרים מזומנים חופשי</h3>
          <ul className="grid grid-cols-4 gap-1 tabular-nums">
            {quarters.map((q) => (
              <li key={q.periodEnd}>
                <div className="text-[11px] text-muted">{q.label}</div>
                <div>
                  <span dir="ltr">{money(q.fcf)}</span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <p data-testid="fundamentals-balance">
        מזומן <span dir="ltr">{money(data.cash)}</span> · חוב <span dir="ltr">{money(data.debt)}</span> · מזומן נטו <span dir="ltr">{money(data.netCash)}</span>
      </p>
      <p className="text-xs text-muted">
        {data.currency && data.currency !== 'USD' && `הנתונים ב-${data.currency} · `}עודכן {etDate(data.fetchedAt)} · צפי: Alpha Vantage
      </p>
    </div>
  );
}

/** Live quarterly numbers for a company, shown at the top of its Fundamentals node. */
export function FundamentalsTable({ symbol }: { symbol: string }) {
  const { data, isLoading, error } = useFundamentals(symbol, true);
  if (isLoading) {
    return (
      <div data-testid="fundamentals-loading" aria-label="טוען מספרים" className="space-y-2 animate-pulse">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-8 rounded bg-surface-2" />
        ))}
      </div>
    );
  }
  if (error || !data) {
    const text =
      error instanceof ApiError && error.status === 404 ? error.message : 'לא הצלחתי לטעון את המספרים כרגע.';
    return (
      <p role="alert" className="text-sm text-muted">
        {text}
      </p>
    );
  }
  return <Table data={data} />;
}

/**
 * The text the owner pastes into his Gemini conversation when Trader cannot
 * answer by itself. Minimal by design — prompt content is a later session
 * (docs/superpowers/specs/2026-10-28-trader-rebuild-design.md). The owner
 * reads and writes Hebrew, so the prompt is Hebrew and asks for a Hebrew answer.
 */
const MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];

/** 2026-10-28 → 28 באוקטובר 2026 */
function formatDate(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return `${d} ב${MONTHS[m - 1]} ${y}`;
}

export function buildPrompt(input: {
  message: string;
  /** New York calendar date, YYYY-MM-DD (see etDate). */
  date: string;
  holdings: string[];
  watchlist: string[];
}): string {
  const holdings = input.holdings.length ? input.holdings.join(', ') : 'אין';
  const watchlist = input.watchlist.length ? input.watchlist.join(', ') : 'אין';
  return [
    `תאריך: ${formatDate(input.date)} (שעון ניו יורק)`,
    '',
    `ההחזקות שלי: ${holdings}`,
    `רשימת המעקב שלי: ${watchlist}`,
    '',
    'השאלה שלי:',
    input.message,
    '',
    'נא לענות בעברית.',
  ].join('\n');
}

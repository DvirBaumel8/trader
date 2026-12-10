// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Lists } from './Lists';

vi.mock('../api/client', async () => {
  const actual = await vi.importActual<typeof import('../api/client')>('../api/client');
  return { ...actual, api: vi.fn() };
});
import { api } from '../api/client';

const LISTS = [
  { id: 'a', name: 'טכנולוגיה', symbols: [{ symbol: 'NVDA', name: 'Nvidia' }, { symbol: 'AMD', name: null }] },
  { id: 'b', name: 'בנקים', symbols: [{ symbol: 'JPM', name: null }] },
];
const sma = (period: number) => ({
  period,
  sessionDate: '2026-12-05',
  above: [
    { symbol: 'NVDA', name: 'Nvidia', close: 120.5, sma: 115.7, distancePct: 4.1, slope: 'up', slopePct: 1.8 },
    { symbol: 'AMD', name: null, close: 100, sma: 99.5, distancePct: 0.5, slope: 'flat', slopePct: 0 },
  ],
  below: [{ symbol: 'INTC', name: null, close: 30, sma: 33, distancePct: -9.1, slope: 'down', slopePct: -2.3 }],
  missing: ['NEW'],
});

const setup = (lists: unknown = LISTS) =>
  vi.mocked(api).mockImplementation((path: string, opts?: { method?: string }) => {
    if (path === '/lists' && !opts?.method) return Promise.resolve(lists);
    if (path.includes('/sma?period=')) return Promise.resolve(sma(Number(path.split('=')[1])));
    return Promise.resolve({ added: [], already: [], notFound: [], full: [] });
  });

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
});
afterEach(cleanup);

const renderIt = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <Lists />
      </MemoryRouter>
    </QueryClientProvider>,
  );
const calls = () => vi.mocked(api).mock.calls.map(([p]) => String(p));

it('shows the first list with above and below sections and counts', async () => {
  setup();
  renderIt();
  expect(await screen.findByText('מעל SMA 50 (2)')).toBeInTheDocument();
  expect(screen.getByText('מתחת ל-SMA 50 (1)')).toBeInTheDocument();
  expect(calls()).toContain('/lists/a/sma?period=50');
  expect(screen.getByText('אין נתונים: NEW')).toBeInTheDocument();
});

it('renders numbers inside dir=ltr with sign and colour', async () => {
  setup();
  renderIt();
  const row = await screen.findByTestId('sma-NVDA');
  const dist = within(row).getByText('+4.1%');
  expect(dist.closest('[dir="ltr"]')).not.toBeNull();
  expect(dist).toHaveClass('text-up');
  expect(within(row).getByText('↗')).toHaveClass('text-up');
  expect(within(row).queryByText(/1\.8%/)).toBeNull();
  expect(within(row).getByText('120.50').closest('[dir="ltr"]')).not.toBeNull();
  expect(within(screen.getByTestId('sma-INTC')).getByText('−9.1%')).toHaveClass('text-down');
  expect(within(screen.getByTestId('sma-AMD')).getByText('→')).toHaveClass('text-muted');
});

it('shows the lists side by side and switches on tap', async () => {
  setup();
  renderIt();
  await screen.findByTestId('sma-NVDA');
  expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['טכנולוגיה', 'בנקים']);
  await userEvent.click(screen.getByRole('tab', { name: 'בנקים' }));
  expect(screen.getByRole('tab', { name: 'בנקים' })).toHaveAttribute('aria-selected', 'true');
  await waitFor(() => expect(calls()).toContain('/lists/b/sma?period=50'));
  expect(window.localStorage.getItem('lists.selected')).toContain('b');
});

it('period chip requests that period and is remembered after remount', async () => {
  setup();
  renderIt();
  await screen.findByTestId('sma-NVDA');
  await userEvent.click(screen.getByRole('button', { name: '200' }));
  await waitFor(() => expect(calls()).toContain('/lists/a/sma?period=200'));
  expect(await screen.findByText('מעל SMA 200 (2)')).toBeInTheDocument();
  cleanup();
  vi.mocked(api).mockClear();
  renderIt();
  expect(await screen.findByText('מעל SMA 200 (2)')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '200' })).toHaveAttribute('aria-pressed', 'true');
});

it('falls back to 50 when the remembered period is not a known one', async () => {
  window.localStorage.setItem('lists.smaPeriod', '30');
  setup();
  renderIt();
  await screen.findByTestId('sma-NVDA');
  expect(calls()).toContain('/lists/a/sma?period=50');
  expect(calls().some((c) => c.includes('period=30'))).toBe(false);
  expect(screen.getByRole('button', { name: '50' })).toHaveAttribute('aria-pressed', 'true');
});

it('delete asks in the page and calls DELETE only after confirm', async () => {
  setup();
  const confirmSpy = vi.spyOn(window, 'confirm');
  renderIt();
  await screen.findByTestId('sma-NVDA');
  await userEvent.click(screen.getByRole('button', { name: 'עריכת רשימה' }));
  await userEvent.click(screen.getByRole('button', { name: 'מחק רשימה' }));
  expect(vi.mocked(api).mock.calls.some(([, o]) => (o as { method?: string } | undefined)?.method === 'DELETE')).toBe(false);
  await userEvent.click(screen.getByRole('button', { name: 'אישור מחיקה' }));
  await waitFor(() => expect(api).toHaveBeenCalledWith('/lists/a', { method: 'DELETE' }));
  expect(confirmSpy).not.toHaveBeenCalled();
});

it('creates a list', async () => {
  setup();
  renderIt();
  await screen.findByTestId('sma-NVDA');
  await userEvent.click(screen.getByRole('button', { name: 'עריכת רשימה' }));
  await userEvent.click(screen.getByRole('button', { name: 'רשימה חדשה' }));
  await userEvent.type(screen.getByPlaceholderText('שם הרשימה'), 'אנרגיה');
  await userEvent.click(screen.getByRole('button', { name: 'צור' }));
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith('/lists', { method: 'POST', body: JSON.stringify({ name: 'אנרגיה' }) }),
  );
});

it('renames a list', async () => {
  setup();
  renderIt();
  await screen.findByTestId('sma-NVDA');
  await userEvent.click(screen.getByRole('button', { name: 'עריכת רשימה' }));
  await userEvent.click(screen.getByRole('button', { name: 'שנה שם' }));
  const box = screen.getByPlaceholderText('שם הרשימה');
  await userEvent.clear(box);
  await userEvent.type(box, 'חדש');
  await userEvent.click(screen.getByRole('button', { name: 'שמור' }));
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith('/lists/a', { method: 'PATCH', body: JSON.stringify({ name: 'חדש' }) }),
  );
});

it('adds tickers to the selected list and summarises', async () => {
  vi.mocked(api).mockImplementation((path: string, opts?: { method?: string }) => {
    if (opts?.method === 'POST') return Promise.resolve({ added: ['GSIT'], already: ['NVDA'], notFound: ['XYZ'], full: [] });
    if (path.includes('/sma?')) return Promise.resolve(sma(50));
    return Promise.resolve(LISTS);
  });
  renderIt();
  const box = await screen.findByPlaceholderText('טיקרים — למשל GSIT, LMND NVDA');
  await userEvent.type(box, 'gsit nvda xyz');
  await userEvent.click(screen.getByRole('button', { name: 'הוסף' }));
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith('/lists/a/items', {
      method: 'POST',
      body: JSON.stringify({ symbols: ['gsit', 'nvda', 'xyz'] }),
    }),
  );
  expect(await screen.findByText('נוספו: GSIT · כבר ברשימה: NVDA · לא נמצאו: XYZ')).toBeInTheDocument();
});

it('shows the empty states', async () => {
  setup([]);
  renderIt();
  expect(await screen.findByText('עוד אין רשימות. צור רשימה ראשונה.')).toBeInTheDocument();
  cleanup();
  setup([{ id: 'e', name: 'ריקה', symbols: [] }]);
  renderIt();
  expect(await screen.findByText('הוסף טיקרים לרשימה.')).toBeInTheDocument();
  expect(calls().some((p) => p.includes('/lists/e/sma'))).toBe(false);
});

it('removes a ticker in edit mode after a second tap', async () => {
  setup();
  renderIt();
  await screen.findByTestId('sma-NVDA');
  await userEvent.click(screen.getByRole('button', { name: 'עריכת רשימה' }));
  expect(screen.getByRole('button', { name: 'שינוי סדר NVDA' })).toBeInTheDocument();
  await userEvent.click(screen.getAllByRole('button', { name: 'הסר' })[0]);
  await userEvent.click(screen.getByRole('button', { name: 'אישור הסרה' }));
  await waitFor(() => expect(api).toHaveBeenCalledWith('/lists/a/items/NVDA', { method: 'DELETE' }));
});

it('falls back to the first list when the saved selection no longer exists', async () => {
  window.localStorage.setItem('lists.selected', JSON.stringify({ v: 'gone', savedAt: Date.now() }));
  setup();
  renderIt();
  await screen.findByTestId('sma-NVDA');
  expect(calls()).toContain('/lists/a/sma?period=50');
  expect(screen.getByRole('tab', { name: 'טכנולוגיה' })).toHaveAttribute('aria-selected', 'true');
});

it('clears a stale create error when the name form is reopened', async () => {
  vi.mocked(api).mockImplementation((path: string, opts?: { method?: string }) => {
    if (opts?.method === 'POST') return Promise.reject(new Error('שם כבר קיים'));
    if (path.includes('/sma?')) return Promise.resolve(sma(50));
    return Promise.resolve(LISTS);
  });
  renderIt();
  await screen.findByTestId('sma-NVDA');
  await userEvent.click(screen.getByRole('button', { name: 'עריכת רשימה' }));
  await userEvent.click(screen.getByRole('button', { name: 'רשימה חדשה' }));
  await userEvent.type(screen.getByPlaceholderText('שם הרשימה'), 'x');
  await userEvent.click(screen.getByRole('button', { name: 'צור' }));
  expect(await screen.findByText('שם כבר קיים')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'ביטול' }));
  await userEvent.click(screen.getByRole('button', { name: 'רשימה חדשה' }));
  expect(screen.queryByText('שם כבר קיים')).toBeNull();
});

it('hides the list edit buttons until edit mode is on', async () => {
  setup();
  renderIt();
  await screen.findByTestId('sma-NVDA');
  for (const name of ['רשימה חדשה', 'שנה שם', 'מחק רשימה']) expect(screen.queryByRole('button', { name })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'עריכת רשימה' }));
  for (const name of ['רשימה חדשה', 'שנה שם', 'מחק רשימה']) expect(screen.getByRole('button', { name })).toBeInTheDocument();
});

it('sorts rows by a column: first tap, second tap reverses, third restores', async () => {
  setup();
  renderIt();
  await screen.findByTestId('sma-NVDA');
  const order = () => screen.getAllByTestId(/^sma-/).map((el) => el.dataset.testid);
  const initial = order();
  const price = () => screen.getAllByRole('button', { name: /^מיון לפי מחיר/ })[0];
  await userEvent.click(price());
  const desc = order();
  await userEvent.click(price());
  const asc = order();
  expect(asc).not.toEqual(desc);
  await userEvent.click(price());
  expect(order()).toEqual(initial);
  expect(window.localStorage.getItem('lists.sort')).not.toBeNull();
});

it('moves a ticker to another list: adds there first, then removes here', async () => {
  setup();
  renderIt();
  await screen.findByTestId('sma-NVDA');
  await userEvent.click(screen.getByRole('button', { name: 'עריכת רשימה' }));
  await userEvent.click(screen.getAllByRole('button', { name: 'העבר' })[0]);
  await userEvent.click(screen.getByRole('button', { name: 'לבנקים' }));
  await waitFor(() => expect(api).toHaveBeenCalledWith('/lists/a/items/NVDA', { method: 'DELETE' }));
  const order = vi.mocked(api).mock.calls.map(([p, o]) => `${(o as { method?: string } | undefined)?.method ?? 'GET'} ${p}`);
  const added = order.indexOf('POST /lists/b/items');
  expect(added).toBeGreaterThanOrEqual(0);
  expect(JSON.parse(String((vi.mocked(api).mock.calls[added][1] as { body: string }).body))).toEqual({ symbols: ['NVDA'] });
  expect(added).toBeLessThan(order.indexOf('DELETE /lists/a/items/NVDA'));
});

it('keeps the ticker when the target list is full', async () => {
  setup();
  vi.mocked(api).mockImplementation((path: string, opts?: { method?: string }) => {
    if (path === '/lists' && !opts?.method) return Promise.resolve(LISTS);
    if (path.includes('/sma?period=')) return Promise.resolve(sma(50));
    if (path === '/lists/b/items') return Promise.resolve({ added: [], already: [], notFound: [], full: ['NVDA'] });
    return Promise.resolve({});
  });
  renderIt();
  await screen.findByTestId('sma-NVDA');
  await userEvent.click(screen.getByRole('button', { name: 'עריכת רשימה' }));
  await userEvent.click(screen.getAllByRole('button', { name: 'העבר' })[0]);
  await userEvent.click(screen.getByRole('button', { name: 'לבנקים' }));
  expect(await screen.findByText('הרשימה בנקים מלאה')).toBeInTheDocument();
  expect(api).not.toHaveBeenCalledWith('/lists/a/items/NVDA', { method: 'DELETE' });
});

it('offers no move when there is only one list', async () => {
  setup([LISTS[0]]);
  renderIt();
  await screen.findByTestId('sma-NVDA');
  await userEvent.click(screen.getByRole('button', { name: 'עריכת רשימה' }));
  expect(screen.queryByRole('button', { name: 'העבר' })).toBeNull();
});

import { useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import { NavLink, Outlet } from 'react-router-dom';
import { api, isWaking, subscribeWaking } from '../api/client';
import { Logo } from './Logo';

type Health = { status: string; database: string; userId: string | null };

/**
 * Silent when healthy, loud when broken. A permanent "everything is fine"
 * badge is noise the user learns to ignore; a bar that only appears on failure
 * is information.
 */
function ConnectionBanner() {
  const { data, isError, isLoading } = useQuery({
    queryKey: ['health'],
    queryFn: () => api<Health>('/health/ping'),
    refetchInterval: 30_000,
    retry: 1,
  });

  const waking = useSyncExternalStore(subscribeWaking, isWaking);

  if (waking) {
    return (
      <div className="bg-accent/15 px-4 py-2 text-center text-xs text-accent">
        השרת מתעורר משינה, זה לוקח עד דקה…
      </div>
    );
  }
  if (isLoading) return null;
  if (!isError && data?.status === 'ok') return null;

  return (
    <div className="bg-down/15 px-4 py-2 text-center text-xs text-down">
      אין חיבור לשרת
    </div>
  );
}

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `shrink-0 border-b-2 px-2 py-2.5 text-xs transition-colors sm:px-3 sm:text-sm ${
    isActive
      ? 'border-accent text-text'
      : 'border-transparent text-muted hover:text-text'
  }`;

export function AppShell() {
  return (
    <div className="mx-auto flex min-h-full max-w-3xl flex-col">
      <header className="flex items-center gap-2.5 px-4 pt-4 pb-3">
        <Logo className="h-6 w-6" />
        <span className="text-[19px] font-semibold tracking-tight">Trader</span>
      </header>

      <ConnectionBanner />

      <nav className="flex justify-around border-b border-border px-2">
        <NavLink to="/" className={linkClass} end>
          צ׳אט
        </NavLink>
        <NavLink to="/holdings" className={linkClass}>
          החזקות
        </NavLink>
        <NavLink to="/watchlist" className={linkClass}>
          מעקב
        </NavLink>
        <NavLink to="/lists" className={linkClass}>
          רשימות
        </NavLink>
        <NavLink to="/earnings" className={linkClass}>
          דוחות
        </NavLink>
        <NavLink to="/knowledge" className={linkClass}>
          ידע
        </NavLink>
      </nav>

      <main className="flex-1 px-4 py-5">
        <Outlet />
      </main>
    </div>
  );
}

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// api/client.ts imports lib/auth, which touches window.localStorage — stub
// it out so this file can test URL construction without a real window.
vi.mock('../lib/auth', () => ({
  getToken: () => null,
  clearToken: () => {},
}));

/**
 * `BASE_URL` (and the `/api` prefix decision derived from it) is computed
 * once, at module load, from `import.meta.env.VITE_API_BASE_URL`. To exercise
 * both the local (unset) and production (set) cases, each test stubs the env
 * var and then re-imports the module fresh via `vi.resetModules()`.
 */
describe('api client URL construction', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.resetModules();
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({
      status: 200,
      ok: true,
      json: async () => ({}),
    });
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('fetches /api/<path> when VITE_API_BASE_URL is unset', async () => {
    vi.stubEnv('VITE_API_BASE_URL', '');
    const { api } = await import('./client');

    await api('/portfolio');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/portfolio');
  });

  it('fetches <base>/api/<path> when VITE_API_BASE_URL is set (production)', async () => {
    vi.stubEnv('VITE_API_BASE_URL', 'https://trader-backend.onrender.com');
    const { api } = await import('./client');

    await api('/portfolio');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://trader-backend.onrender.com/api/portfolio',
    );
  });

  it('fetches <base>/api/health/ping, same prefix as every other route', async () => {
    // The backend excludes health from its global 'api' prefix (so a
    // caller hitting it directly, unprefixed, still works), but it ALSO
    // rewrites '/api/health*' back to '/health*' before routing — which is
    // what lets this go through the local Vite dev proxy at all: Vite only
    // forwards paths under /api, so a bare '/health/ping' request used to
    // fall through to Vite's own index.html instead of the backend,
    // showing a permanent false "Can't reach the server" banner in every
    // local dev session.
    vi.stubEnv('VITE_API_BASE_URL', 'https://trader-backend.onrender.com');
    const { api } = await import('./client');

    await api('/health/ping');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://trader-backend.onrender.com/api/health/ping',
    );
  });

  it('merges a caller-supplied init.headers instead of replacing the default headers', async () => {
    vi.stubEnv('VITE_API_BASE_URL', '');
    const { api } = await import('./client');

    await api('/portfolio', { headers: { 'X-Extra': 'yes' } });

    const options = fetchMock.mock.calls[0][1] as RequestInit;
    const headers = options.headers as Record<string, string>;
    expect(headers['Content-Type']).toBe('application/json');
    expect(headers['X-Extra']).toBe('yes');
  });
});

describe('api client while Render wakes the server', () => {
  const ok = (body: unknown = {}) => ({ status: 200, ok: true, json: async () => body });
  const down = { status: 503, ok: false, json: async () => ({}) };

  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    vi.stubEnv('VITE_API_BASE_URL', '');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('wakes the server before a change and sends the change exactly once', async () => {
    const calls: string[] = [];
    let pings = 0;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${url}`);
      if (url.endsWith('/health/ping')) {
        if (++pings < 3) throw new TypeError('Failed to fetch');
        return ok({ status: 'ok' });
      }
      return ok({ id: '1' });
    }));
    const { api, isWaking } = await import('./client');

    const p = api('/lists', { method: 'POST', body: '{}' });
    await vi.advanceTimersByTimeAsync(0);
    expect(isWaking()).toBe(true);
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(p).resolves.toEqual({ id: '1' });
    expect(isWaking()).toBe(false);
    expect(calls.filter((c) => c === 'POST /api/lists')).toHaveLength(1);
    expect(calls.at(-1)).toBe('POST /api/lists');
  });

  it('skips the wake check when the server answered recently', async () => {
    const fetchMock = vi.fn(async () => ok());
    vi.stubGlobal('fetch', fetchMock);
    const { api } = await import('./client');
    await api('/lists');
    fetchMock.mockClear();
    await api('/lists', { method: 'POST', body: '{}' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries a read once after a 503 from the sleeping server', async () => {
    let lists = 0;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/health/ping')) return ok({ status: 'ok' });
      return ++lists === 1 ? down : ok(['a']);
    }));
    const { api } = await import('./client');
    await expect(api('/lists')).resolves.toEqual(['a']);
    expect(lists).toBe(2);
  });

  it('retries a read once after a network error', async () => {
    let lists = 0;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/health/ping')) return ok({ status: 'ok' });
      if (++lists === 1) throw new TypeError('Failed to fetch');
      return ok(['a']);
    }));
    const { api } = await import('./client');
    await expect(api('/lists')).resolves.toEqual(['a']);
  });

  it('gives up with a clear error when the server never wakes', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }));
    const { api } = await import('./client');
    const p = api('/lists', { method: 'POST', body: '{}' });
    const settled = expect(p).rejects.toThrow('השרת לא התעורר');
    await vi.advanceTimersByTimeAsync(100_000);
    await settled;
  });
});

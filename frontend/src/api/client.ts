import { clearToken, getToken } from '../lib/auth';

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

/**
 * Relative in local/dev so dev proxies handle it and it works from
 * localhost and the phone alike. In production BASE_URL is the backend's
 * absolute origin.
 *
 * Always under /api, health endpoints included — even though the backend
 * mounts health outside its own global 'api' prefix, it also rewrites
 * '/api/health*' back to '/health*' before routing, precisely so every
 * caller can use one consistent prefix. That rewrite is not optional
 * plumbing: the local Vite dev proxy only forwards paths under /api, so a
 * bare '/health/ping' silently missed it and fell through to Vite's own
 * index.html instead of the backend — a permanent false "Can't reach the
 * server" banner in every local dev session, never seen in production
 * where frontend and backend already sit on different origins.
 */
export function apiUrl(path: string): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return `${BASE_URL}/api${cleanPath}`;
}

/**
 * The API runs on Render's free plan, which sleeps after 15 idle minutes and
 * takes up to a minute to wake. While it wakes, requests fail (a network
 * error or a 502/503/504 from Render's edge), so:
 * - a change (POST/PUT/PATCH/DELETE) first makes sure the server is awake,
 *   then is sent once; it is never resent, so nothing is created twice;
 * - a read that fails that way waits for the server and is tried once more.
 * `waking` drives the "server is waking" banner.
 */
const WAKE_TIMEOUT_MS = 90_000;
const AWAKE_FOR_MS = 5 * 60_000;
let lastOk = 0;
let wakePromise: Promise<void> | null = null;
const listeners = new Set<() => void>();
let waking = false;

function setWaking(v: boolean) {
  if (waking === v) return;
  waking = v;
  listeners.forEach((l) => l());
}

export function subscribeWaking(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function isWaking(): boolean {
  return waking;
}

const sleepy = (status: number) => status === 502 || status === 503 || status === 504;

/** Resolves once /health/ping answers 200; rejects after WAKE_TIMEOUT_MS. */
export function wakeServer(pauseMs = 3000): Promise<void> {
  if (Date.now() - lastOk < AWAKE_FOR_MS) return Promise.resolve();
  wakePromise ??= (async () => {
    const deadline = Date.now() + WAKE_TIMEOUT_MS;
    let first = true;
    try {
      for (;;) {
        try {
          const res = await fetch(apiUrl('/health/ping'));
          if (res.ok) {
            lastOk = Date.now();
            return;
          }
        } catch {
          // still asleep
        }
        if (first) setWaking(true);
        first = false;
        if (Date.now() > deadline) throw new ApiError('השרת לא התעורר, נסה שוב בעוד דקה', 503);
        await new Promise((r) => setTimeout(r, pauseMs));
      }
    } finally {
      setWaking(false);
      wakePromise = null;
    }
  })();
  return wakePromise;
}

async function send(url: string, init: RequestInit | undefined, token: string | null): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init?.headers,
    },
  });
  if (res.ok) lastOk = Date.now();
  return res;
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getToken();
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const url = apiUrl(path);
  const isRead = !init?.method || init.method.toUpperCase() === 'GET';
  const isHealth = cleanPath.startsWith('/health');

  let res: Response;
  if (!isRead) {
    await wakeServer();
    res = await send(url, init, token);
  } else {
    try {
      res = await send(url, init, token);
    } catch (e) {
      if (isHealth) throw e;
      await wakeServer();
      res = await send(url, init, token);
    }
    if (sleepy(res.status) && !isHealth) {
      lastOk = 0;
      await wakeServer();
      res = await send(url, init, token);
    }
  }

  if (res.status === 401) {
    if (!cleanPath.startsWith('/auth/login') && !isHealth) {
      clearToken();
      window.location.href = '/login';
    }
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    // Nest validation errors carry an array of English messages: show a plain Hebrew one instead.
    const message = typeof body.message === 'string' && body.message ? body.message : `הבקשה נכשלה (${res.status})`;
    throw new ApiError(message, res.status);
  }
  return res.json() as Promise<T>;
}

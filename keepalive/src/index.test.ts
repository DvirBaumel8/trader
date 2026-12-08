import { describe, expect, it, vi } from 'vitest';

import worker, { runMorningAlert, RUN_URL } from './index';

const TOKEN = 'secret-token-123';

describe('runMorningAlert', () => {
  it('POSTs to the run URL with the cron token header', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(Response.json({ result: 'sent', sessionDate: '2026-12-08' }));
    const logger = { log: vi.fn(), error: vi.fn() };

    await runMorningAlert(TOKEN, fetcher, logger);

    expect(RUN_URL).toBe('https://trader-backend-ufhg.onrender.com/api/alerts/sma/run');
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe(RUN_URL);
    expect(init.method).toBe('POST');
    expect(init.headers['x-cron-token']).toBe(TOKEN);
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(logger.log).toHaveBeenCalledWith(expect.stringContaining('sent'));
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('logs a 401 without the token and does not retry', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response('no', { status: 401 }));
    const logger = { log: vi.fn(), error: vi.fn() };

    await runMorningAlert(TOKEN, fetcher, logger);

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('401'));
    expect(JSON.stringify([logger.log.mock.calls, logger.error.mock.calls])).not.toContain(TOKEN);
  });

  it('logs a network error without the token', async () => {
    const fetcher = vi.fn().mockRejectedValue(new Error('connection reset'));
    const logger = { log: vi.fn(), error: vi.fn() };

    await runMorningAlert(TOKEN, fetcher, logger);

    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('connection reset'));
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain(TOKEN);
  });
});

describe('scheduled', () => {
  it('hands the call to waitUntil', () => {
    const waitUntil = vi.fn();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ result: 'skipped' })));
    (worker as any).scheduled({}, { CRON_TOKEN: TOKEN }, { waitUntil });
    expect(waitUntil).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});

export const RUN_URL = 'https://trader-backend-ufhg.onrender.com/api/alerts/sma/run';

type Fetcher = typeof fetch;
type Logger = Pick<Console, 'log' | 'error'>;

// Calls the backend's morning SMA alert job. The server decides whether it is
// the right time of day and de-duplicates, so extra cron runs are harmless.
// Never log the token.
export async function runMorningAlert(
  token: string,
  fetcher: Fetcher = fetch,
  logger: Logger = console,
): Promise<void> {
  if (!token) {
    logger.error('SMA morning call skipped: CRON_TOKEN is not set');
    return;
  }
  try {
    const response = await fetcher(RUN_URL, {
      method: 'POST',
      headers: { 'x-cron-token': token },
      signal: AbortSignal.timeout(180_000),
    });
    if (!response.ok) {
      logger.error(`SMA morning call returned HTTP ${response.status}`);
      return;
    }
    const body = (await response.json().catch(() => ({}))) as { result?: unknown };
    logger.log(`SMA morning call status ${response.status} result ${String(body.result)}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error(`SMA morning call failed: ${message}`);
  }
}

export default {
  scheduled(_controller, env, ctx) {
    ctx.waitUntil(runMorningAlert(env.CRON_TOKEN));
  },
} satisfies ExportedHandler<{ CRON_TOKEN: string }>;

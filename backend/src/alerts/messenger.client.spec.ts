import { afterEach, describe, expect, it } from 'vitest';
import { MessengerClient } from './messenger.client.js';

const KEYS = ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID', 'CALLMEBOT_PHONE', 'CALLMEBOT_APIKEY'];

function setup(env: Record<string, string>, status = 200) {
  for (const k of KEYS) delete process.env[k];
  Object.assign(process.env, env);
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetchFn = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return { status } as Response;
  }) as unknown as typeof fetch;
  return { client: new MessengerClient(fetchFn), calls };
}

describe('MessengerClient', () => {
  afterEach(() => {
    for (const k of KEYS) delete process.env[k];
  });

  it('prefers Telegram and posts the text as JSON', async () => {
    const { client, calls } = setup({ TELEGRAM_BOT_TOKEN: 't0k', TELEGRAM_CHAT_ID: '42', CALLMEBOT_PHONE: '1', CALLMEBOT_APIKEY: 'k' });
    expect(client.configured()).toBe(true);
    await client.send('hi ⭐');
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://api.telegram.org/bott0k/sendMessage');
    expect(calls[0].init?.method).toBe('POST');
    expect(JSON.parse(String(calls[0].init?.body))).toMatchObject({ chat_id: '42', text: 'hi ⭐' });
  });

  it('falls back to CallMeBot', async () => {
    const { client, calls } = setup({ CALLMEBOT_PHONE: '+972', CALLMEBOT_APIKEY: 'k' });
    await client.send('a b');
    expect(calls[0].url).toBe('https://api.callmebot.com/whatsapp.php?phone=%2B972&text=a%20b&apikey=k');
  });

  it('is not configured without either pair', async () => {
    const { client } = setup({ TELEGRAM_BOT_TOKEN: 't0k' });
    expect(client.configured()).toBe(false);
    await expect(client.send('x')).rejects.toThrow('messenger not configured');
  });

  it('reports a bad status without the token', async () => {
    const { client } = setup({ TELEGRAM_BOT_TOKEN: 'secret-token', TELEGRAM_CHAT_ID: '42' }, 401);
    const err = await client.send('x').catch((e: Error) => e);
    expect((err as Error).message).toBe('telegram status 401');
    expect((err as Error).message).not.toContain('secret-token');
  });
});

import { Injectable, Optional } from '@nestjs/common';

/**
 * Sends one morning-message part to the owner's phone. Telegram when
 * TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are set, else WhatsApp through
 * CallMeBot (CALLMEBOT_PHONE, CALLMEBOT_APIKEY). Errors carry the status only,
 * never the URL: both URLs hold a secret.
 */
@Injectable()
export class MessengerClient {
  constructor(@Optional() private readonly fetchFn: typeof fetch = (...a) => fetch(...a)) {}

  configured(): boolean {
    return this.channel() !== null;
  }

  async send(text: string): Promise<void> {
    const channel = this.channel();
    if (channel === 'telegram') {
      const token = process.env.TELEGRAM_BOT_TOKEN!;
      await this.call('telegram', `https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: process.env.TELEGRAM_CHAT_ID, text, disable_web_page_preview: true }),
      });
      return;
    }
    if (channel === 'callmebot') {
      const url =
        `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(process.env.CALLMEBOT_PHONE!)}` +
        `&text=${encodeURIComponent(text)}&apikey=${encodeURIComponent(process.env.CALLMEBOT_APIKEY!)}`;
      await this.call('callmebot', url);
      return;
    }
    throw new Error('messenger not configured');
  }

  private channel(): 'telegram' | 'callmebot' | null {
    if (process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID) return 'telegram';
    if (process.env.CALLMEBOT_PHONE && process.env.CALLMEBOT_APIKEY) return 'callmebot';
    return null;
  }

  private async call(name: string, url: string, init?: RequestInit): Promise<void> {
    let status: number;
    try {
      status = (await this.fetchFn(url, init)).status;
    } catch {
      throw new Error(`${name} request failed`);
    }
    if (status < 200 || status > 299) throw new Error(`${name} status ${status}`);
  }
}

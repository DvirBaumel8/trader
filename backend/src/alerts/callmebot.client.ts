import { Injectable, Optional } from '@nestjs/common';

/** Sends one WhatsApp text via CallMeBot. Errors carry the status only, never the URL. */
@Injectable()
export class CallMeBotClient {
  constructor(@Optional() private readonly fetchFn: typeof fetch = (...a) => fetch(...a)) {}

  async send(text: string): Promise<void> {
    const phone = process.env.CALLMEBOT_PHONE;
    const apikey = process.env.CALLMEBOT_APIKEY;
    if (!phone || !apikey) throw new Error('callmebot not configured');
    const url =
      `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(phone)}` +
      `&text=${encodeURIComponent(text)}&apikey=${encodeURIComponent(apikey)}`;
    let status: number;
    try {
      status = (await this.fetchFn(url)).status;
    } catch {
      throw new Error('callmebot request failed');
    }
    if (status < 200 || status > 299) throw new Error(`callmebot status ${status}`);
  }
}

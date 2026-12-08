import { Controller, Headers, HttpCode, Post, UnauthorizedException } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import { Public } from '../auth/public.decorator.js';
import { AlertsService } from './alerts.service.js';

@Controller('alerts/sma')
export class AlertsController {
  constructor(private readonly alerts: AlertsService) {}

  @Public()
  @Post('run')
  @HttpCode(200)
  async run(@Headers('x-cron-token') token: string | undefined) {
    checkToken(token);
    return this.alerts.run();
  }

  /** Sends the message now, outside the window, without recording a run. */
  @Public()
  @Post('test')
  @HttpCode(200)
  async test(@Headers('x-cron-token') token: string | undefined) {
    checkToken(token);
    return this.alerts.test();
  }
}

function checkToken(token: string | undefined): void {
  const expected = process.env.CRON_TOKEN;
  if (!expected || !token) throw new UnauthorizedException();
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new UnauthorizedException();
}

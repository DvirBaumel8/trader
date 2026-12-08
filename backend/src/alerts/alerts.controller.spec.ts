import { afterEach, describe, expect, it } from 'vitest';
import { UnauthorizedException } from '@nestjs/common';
import { AlertsController } from './alerts.controller.js';

const svc = { run: async () => ({ result: 'sent' as const, sessionDate: '2026-12-04' }) };
const ctl = () => new AlertsController(svc as never);

describe('POST /alerts/sma/run', () => {
  afterEach(() => {
    delete process.env.CRON_TOKEN;
  });

  it('401 without a header', async () => {
    process.env.CRON_TOKEN = 'secret';
    await expect(ctl().run(undefined)).rejects.toBeInstanceOf(UnauthorizedException);
  });
  it('401 on a wrong token', async () => {
    process.env.CRON_TOKEN = 'secret';
    await expect(ctl().run('wrong')).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(ctl().run('secre')).rejects.toBeInstanceOf(UnauthorizedException);
  });
  it('401 when CRON_TOKEN is unset, even with an empty header', async () => {
    delete process.env.CRON_TOKEN;
    await expect(ctl().run('')).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(ctl().run('x')).rejects.toBeInstanceOf(UnauthorizedException);
  });
  it('runs with the right token', async () => {
    process.env.CRON_TOKEN = 'secret';
    expect(await ctl().run('secret')).toEqual({ result: 'sent', sessionDate: '2026-12-04' });
  });
});

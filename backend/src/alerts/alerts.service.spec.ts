import { afterEach, describe, expect, it } from 'vitest';
import { AlertsService } from './alerts.service.js';

// Mon 7 Dec 2026 10:30 Israel (UTC+2) = 08:30 UTC.
const MON_1030 = new Date('2026-12-07T08:30:00Z');
const MON_0930 = new Date('2026-12-07T07:30:00Z');
const SAT_1030 = new Date('2026-12-05T08:30:00Z');
const SESSION = '2026-12-04'; // Friday, last complete session before Mon

const flat = (n: number) => Array.from({ length: n }, () => 100);
// Last close crosses above SMA 20.
const crossing = [...flat(30), 110];

class FakeRepo {
  rows = new Map<string, { sessionDate: string; sentAt: Date; status: string; detail: string | null }>();
  async query(_sql: string, params: unknown[]) {
    if (_sql.trimStart().startsWith('UPDATE')) return this.takeover(_sql, params);
    const [sessionDate, sentAt] = params as [string, Date];
    if (this.rows.has(sessionDate)) return [];
    this.rows.set(sessionDate, { sessionDate, sentAt, status: 'failed', detail: 'sending' });
    return [{ sessionDate }];
  }
  async takeover(sql: string, params: unknown[]) {
    void sql;
    const [d, now] = params as [string, Date];
    const r = this.rows.get(d);
    if (!r || r.status !== 'failed') return [];
    const detail = r.detail ?? '';
    const stale = detail === 'sending' && r.sentAt.getTime() < now.getTime() - 10 * 60_000;
    if (!((detail !== 'sending' && !detail.startsWith('partial')) || stale)) return [];
    Object.assign(r, { sentAt: now, status: 'failed', detail: 'sending' });
    return [{ sessionDate: d }];
  }
  async update(where: { sessionDate: string }, patch: { status: string; detail: string | null }) {
    Object.assign(this.rows.get(where.sessionDate)!, patch);
  }
}

function make(opts: {
  lists?: { id: string; name: string; symbols: { symbol: string; name: string | null }[] }[];
  data?: Record<string, { sessionDate: string; closes: number[] } | null>;
  sendFails?: number;
  env?: Record<string, string | undefined>;
} = {}) {
  const repo = new FakeRepo();
  const sent: string[] = [];
  let fails = opts.sendFails ?? 0;
  const client = {
    configured: () => Boolean(process.env.CALLMEBOT_PHONE && process.env.CALLMEBOT_APIKEY),
    send: async (text: string) => {
      if (fails > 0) {
        fails--;
        throw new Error('callmebot status 500');
      }
      await Promise.resolve();
      sent.push(text);
    },
  };
  const data = opts.data ?? { SPY: { sessionDate: SESSION, closes: flat(40) }, AAA: { sessionDate: SESSION, closes: crossing } };
  const sma = { closes: async (syms: string[]) => new Map(syms.map((s) => [s.toUpperCase(), data[s.toUpperCase()] ?? null])) };
  const lists = {
    allForUser: async () => opts.lists ?? [{ id: '1', name: 'Tech', symbols: [{ symbol: 'AAA', name: null }] }],
  };
  const users = { ensureDefaultUser: async () => ({ id: 'u1' }) };
  const env = opts.env ?? { CALLMEBOT_PHONE: '1', CALLMEBOT_APIKEY: 'k', ALERT_NAME: 'Alex' };
  for (const k of ['CALLMEBOT_PHONE', 'CALLMEBOT_APIKEY', 'ALERT_NAME']) {
    if (env[k] === undefined) delete process.env[k];
    else process.env[k] = env[k];
  }
  const svc = new AlertsService(repo as never, lists as never, users as never, sma as never, client as never);
  return { svc, repo, sent };
}

describe('AlertsService.run', () => {
  afterEach(() => {
    for (const k of ['CALLMEBOT_PHONE', 'CALLMEBOT_APIKEY', 'ALERT_NAME']) delete process.env[k];
  });

  it('sends at Mon 10:30 Israel and records sent', async () => {
    const { svc, repo, sent } = make();
    expect(await svc.run(MON_1030)).toEqual({ result: 'sent', sessionDate: SESSION });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('Good morning Alex 👋 Crossings on Fri 4 Dec:');
    expect(sent[0]).toContain('AAA ⬆️ crossed above SMA 20');
    expect(repo.rows.get(SESSION)?.status).toBe('sent');
  });

  it('skips outside the window', async () => {
    const { svc, sent, repo } = make();
    expect((await svc.run(MON_0930)).result).toBe('skipped');
    expect((await svc.run(SAT_1030)).result).toBe('skipped');
    expect((await svc.run(new Date('2026-12-07T09:00:00Z'))).result).toBe('skipped'); // 11:00
    expect(sent).toHaveLength(0);
    expect(repo.rows.size).toBe(0);
  });

  it('accepts 10:15 and 10:59 Israel', async () => {
    expect((await make().svc.run(new Date('2026-12-07T08:15:00Z'))).result).toBe('sent');
    expect((await make().svc.run(new Date('2026-12-07T08:59:00Z'))).result).toBe('sent');
    expect((await make().svc.run(new Date('2026-12-07T08:14:00Z'))).result).toBe('skipped');
  });

  it('second call is already-sent', async () => {
    const { svc, sent } = make();
    await svc.run(MON_1030);
    expect((await svc.run(MON_1030)).result).toBe('already-sent');
    expect(sent).toHaveLength(1);
  });

  it('two concurrent calls send once', async () => {
    const { svc, sent } = make();
    const [a, b] = await Promise.all([svc.run(MON_1030), svc.run(MON_1030)]);
    expect([a.result, b.result].sort()).toEqual(['already-sent', 'sent']);
    expect(sent).toHaveLength(1);
  });

  it('retries a part once, then records failed', async () => {
    const one = make({ sendFails: 1 });
    expect((await one.svc.run(MON_1030)).result).toBe('sent');
    const two = make({ sendFails: 2 });
    expect((await two.svc.run(MON_1030)).result).toBe('failed');
    expect(two.repo.rows.get(SESSION)?.status).toBe('failed');
    expect(two.repo.rows.get(SESSION)?.detail).toBe('callmebot status 500');
  });

  it('writes empty and sends nothing when there are no tickers', async () => {
    const { svc, sent, repo } = make({ lists: [{ id: '1', name: 'T', symbols: [] }] });
    expect((await svc.run(MON_1030)).result).toBe('empty');
    expect(sent).toHaveLength(0);
    expect(repo.rows.get(SESSION)?.status).toBe('empty');
  });

  it('fails without writing when SPY cannot load', async () => {
    const { svc, sent, repo } = make({ data: { SPY: null, AAA: { sessionDate: SESSION, closes: crossing } } });
    expect((await svc.run(MON_1030)).result).toBe('failed');
    expect(sent).toHaveLength(0);
    expect(repo.rows.size).toBe(0);
  });

  it('puts null and stale tickers in Could not load', async () => {
    const { svc, sent } = make({
      lists: [{ id: '1', name: 'T', symbols: [{ symbol: 'AAA', name: null }, { symbol: 'BAD', name: null }, { symbol: 'OLD', name: null }] }],
      data: {
        SPY: { sessionDate: SESSION, closes: flat(40) },
        AAA: { sessionDate: SESSION, closes: crossing },
        BAD: null,
        OLD: { sessionDate: '2026-12-03', closes: crossing },
      },
    });
    await svc.run(MON_1030);
    expect(sent[0]).toContain('Could not load: BAD, OLD');
  });

  it('fails when no messenger is configured, without leaking', async () => {
    const { svc, sent, repo } = make({ env: { ALERT_NAME: 'Alex' } });
    expect((await svc.run(MON_1030)).result).toBe('failed');
    expect(sent).toHaveLength(0);
    expect(repo.rows.get(SESSION)?.detail).toBe('messenger not configured');
  });

  it('retries a failed row where nothing was delivered', async () => {
    const { svc, repo, sent } = make({ sendFails: 2 });
    expect((await svc.run(MON_1030)).result).toBe('failed');
    expect((await svc.run(MON_1030)).result).toBe('sent');
    expect(sent).toHaveLength(1);
    expect(repo.rows.get(SESSION)?.status).toBe('sent');
  });

  it('never retries a partial send', async () => {
    const syms = Array.from({ length: 60 }, (_, i) => ({ symbol: `SYM${i}`, name: null }));
    const data: Record<string, { sessionDate: string; closes: number[] } | null> = {
      SPY: { sessionDate: SESSION, closes: flat(40) },
    };
    for (const s of syms) data[s.symbol] = { sessionDate: SESSION, closes: crossing };
    const { svc, repo, sent } = make({ lists: [{ id: '1', name: 'Big', symbols: syms }], data });
    // First part succeeds, then the second fails twice.
    const client = (svc as unknown as { client: { send: (t: string) => Promise<void> } }).client;
    const orig = client.send;
    let calls = 0;
    client.send = async (t) => {
      if (++calls > 1) throw new Error('callmebot status 500');
      return orig(t);
    };
    expect((await svc.run(MON_1030)).result).toBe('failed');
    expect(repo.rows.get(SESSION)?.detail).toMatch(/^partial: sent 1 of \d+/);
    expect((await svc.run(MON_1030)).result).toBe('already-sent');
    expect(sent).toHaveLength(1);
  });

  it('takes over a stale sending row but not a fresh one', async () => {
    const stale = make();
    stale.repo.rows.set(SESSION, { sessionDate: SESSION, sentAt: new Date(MON_1030.getTime() - 11 * 60_000), status: 'failed', detail: 'sending' });
    expect((await stale.svc.run(MON_1030)).result).toBe('sent');
    const fresh = make();
    fresh.repo.rows.set(SESSION, { sessionDate: SESSION, sentAt: new Date(MON_1030.getTime() - 2 * 60_000), status: 'failed', detail: 'sending' });
    expect((await fresh.svc.run(MON_1030)).result).toBe('already-sent');
    expect(fresh.sent).toHaveLength(0);
  });

  it('never retries sent or empty rows', async () => {
    for (const status of ['sent', 'empty']) {
      const m = make();
      m.repo.rows.set(SESSION, { sessionDate: SESSION, sentAt: MON_1030, status, detail: null });
      expect((await m.svc.run(MON_1030)).result).toBe('already-sent');
    }
  });

  it('honours summer time (UTC+3)', async () => {
    const { svc } = make();
    expect((await svc.run(new Date('2026-07-06T08:30:00Z'))).result).toBe('skipped'); // 11:30
    expect((await make().svc.run(new Date('2026-07-06T07:30:00Z'))).result).not.toBe('skipped'); // 10:30
  });
});

describe('AlertsService.test', () => {
  afterEach(() => {
    for (const k of ['CALLMEBOT_PHONE', 'CALLMEBOT_APIKEY', 'ALERT_NAME']) delete process.env[k];
  });

  it('sends now, outside the window, marked as a test, and records nothing', async () => {
    const { svc, repo, sent } = make();
    expect(await svc.test(SAT_1030)).toEqual({ result: 'sent', sessionDate: SESSION });
    expect(sent).toHaveLength(1);
    expect(sent[0].startsWith('🧪 TEST\nGood morning Alex 👋')).toBe(true);
    expect(repo.rows.size).toBe(0);
    // The real morning run still sends afterwards.
    expect((await svc.run(MON_1030)).result).toBe('sent');
  });

  it('reports a missing messenger setup without sending', async () => {
    const { svc, sent } = make({ env: {} });
    expect(await svc.test(SAT_1030)).toEqual({ result: 'failed', detail: 'messenger not configured' });
    expect(sent).toHaveLength(0);
  });
});

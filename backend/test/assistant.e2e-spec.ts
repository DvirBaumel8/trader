import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { http, login } from './http.js';
import { AppModule } from '../src/app.module.js';
import { YahooClient } from '../src/market-data/yahoo.client.js';
import { LlmClient } from '../src/llm/llm.client.js';
import { yahooStub } from './yahoo-stub.js';

const routes: Record<string, unknown> = {
  'קניתי את LMND ואת NVDA': { action: 'buy', symbols: ['LMND', 'NVDA'] },
  'קניתי: 1. TSLA 2. ZZZZ': { action: 'buy', symbols: ['TSLA', 'ZZZZ'] },
  'מכרתי את LMND': { action: 'sell', symbols: ['LMND'] },
  'מכרתי את AAPL': { action: 'sell', symbols: ['AAPL'] },
  'תעקוב אחרי AMD': { action: 'watch', symbols: ['AMD'] },
  'תוריד מהרשימה את AMD': { action: 'unwatch', symbols: ['AMD'] },
  'כדאי לי לקנות NVDA?': { action: 'buy', symbols: ['NVDA'] },
};
const llmStub = {
  isConfigured: () => true,
  generateJson: async ({ user }: { user: string }) => {
    if (user === 'המודל מושבת') throw new Error('503');
    return routes[user] ?? { action: 'none', symbols: [] };
  },
};

describe('Assistant (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let token: string;
  const stub = yahooStub();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(YahooClient)
      .useValue(stub)
      .overrideProvider(LlmClient)
      .useValue(llmStub)
      .compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = app.get(DataSource);
    token = await login(app);
  });

  beforeEach(async () => {
    await dataSource.query('TRUNCATE holdings, watchlist_items, daily_closes RESTART IDENTITY CASCADE');
  });

  afterAll(async () => {
    await app.close();
  });

  const say = (text: string) => http(app, token).post('/assistant').send({ text }).expect(201);
  const heldSymbols = async () => (await http(app, token).get('/holdings')).body.map((h: { symbol: string }) => h.symbol);
  const watchedSymbols = async () => (await http(app, token).get('/watchlist')).body.map((w: { symbol: string }) => w.symbol);

  it('buys several tickers, then reports them as already held', async () => {
    expect((await say('קניתי את LMND ואת NVDA')).body).toEqual({ kind: 'done', message: 'נוספו: LMND, NVDA' });
    expect((await say('קניתי את LMND ואת NVDA')).body).toEqual({ kind: 'done', message: 'כבר בהחזקות: LMND, NVDA' });
  });

  it('buys from a numbered list and skips the unknown ticker', async () => {
    expect((await say('קניתי: 1. TSLA 2. ZZZZ')).body).toEqual({ kind: 'done', message: "נוספו: TSLA\nלא נמצאו: ZZZZ" });
    expect(await heldSymbols()).toEqual(['TSLA']);
  });

  it('sell removes the holding and moves it to the watchlist', async () => {
    await say('קניתי את LMND ואת NVDA');
    expect((await say('מכרתי את LMND')).body).toEqual({ kind: 'done', message: 'נמכרו והועברו לרשימת המעקב: LMND' });
    expect(await heldSymbols()).not.toContain('LMND');
    expect(await watchedSymbols()).toContain('LMND');
  });

  it('selling something not held reports it and does not watch it', async () => {
    expect((await say('מכרתי את AAPL')).body).toEqual({ kind: 'done', message: 'לא בהחזקות: AAPL' });
    expect(await watchedSymbols()).not.toContain('AAPL');
  });

  it('watches and unwatches', async () => {
    expect((await say('תעקוב אחרי AMD')).body).toEqual({ kind: 'done', message: 'במעקב: AMD' });
    expect((await say('תעקוב אחרי AMD')).body).toEqual({ kind: 'done', message: 'כבר במעקב: AMD' });
    expect((await say('תוריד מהרשימה את AMD')).body).toEqual({ kind: 'done', message: 'הוסרו מהמעקב: AMD' });
    expect((await say('תוריד מהרשימה את AMD')).body).toEqual({ kind: 'done', message: 'לא ברשימת המעקב: AMD' });
  });

  it('a question never acts', async () => {
    expect((await say('כדאי לי לקנות NVDA?')).body.kind).toBe('prompt');
    expect(await heldSymbols()).toEqual([]);
  });

  it('falls back to a prompt with a note when the model is down', async () => {
    const res = await say('המודל מושבת');
    expect(res.body.kind).toBe('prompt');
    expect(res.body.note).toBe('לא הצלחתי להבין את זה אוטומטית — הנה פרומפט במקום.');
  });

  it('turns anything else into a prompt with holdings and watchlist', async () => {
    await say('קניתי את LMND ואת NVDA');
    await say('תעקוב אחרי AMD');
    const res = await say('מה דעתך על התיק שלי?');
    expect(res.body.kind).toBe('prompt');
    expect(res.body).not.toHaveProperty('note');
    expect(res.body.text).toContain('ההחזקות שלי: LMND, NVDA');
    expect(res.body.text).toContain('רשימת המעקב שלי: AMD');
    expect(res.body.text).toContain('השאלה שלי:\nwhat do you think about my portfolio?');
    expect(res.body.text).toMatch(/^תאריך: \d{1,2} ב\S+ \d{4} \(שעון ניו יורק\)/);
  });

  it('rejects an empty or oversized message', async () => {
    await http(app, token).post('/assistant').send({ text: '' }).expect(400);
    await http(app, token).post('/assistant').send({ text: 'x'.repeat(2001) }).expect(400);
  });
});

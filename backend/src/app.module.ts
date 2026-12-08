import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { RequestLoggingMiddleware } from './common/request-logging.middleware.js';
import { UserContextMiddleware } from './users/user-context.middleware.js';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HealthModule } from './health/health.module.js';
import { AuthModule } from './auth/auth.module.js';
import { UsersModule } from './users/users.module.js';
import { InstrumentsModule } from './instruments/instruments.module.js';
import { WatchlistModule } from './watchlist/watchlist.module.js';
import { HoldingsModule } from './holdings/holdings.module.js';
import { TickerListsModule } from './ticker-lists/ticker-lists.module.js';
import { AssistantModule } from './assistant/assistant.module.js';
import { EarningsModule } from './earnings/earnings.module.js';
import { MarketModule } from './market/market.module.js';
import { KnowledgeModule } from './knowledge/knowledge.module.js';
import { AlertsModule } from './alerts/alerts.module.js';
import { buildConnectionOptions } from './database/connection-options.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({
      useFactory: () => ({
        type: 'postgres' as const,
        ...buildConnectionOptions(
          process.env,
          process.env.NODE_ENV === 'test' ? 'trader_test' : undefined,
        ),
        autoLoadEntities: true,
        // Schema now comes from src/database/migrations — see
        // docs/superpowers/specs/2026-09-01-deployment-design.md for why
        // synchronize is unsafe against a persistent shared database.
        synchronize: false,
      }),
    }),
    UsersModule,
    InstrumentsModule,
    WatchlistModule,
    HoldingsModule,
    TickerListsModule,
    AlertsModule,
    AssistantModule,
    EarningsModule,
    MarketModule,
    KnowledgeModule,
    HealthModule,
    AuthModule,
  ],
})
export class AppModule implements NestModule {
  /**
   * Applied to every route. A slow request is worth seeing whichever endpoint
   * it hit — see RequestLoggingMiddleware.
   */
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(RequestLoggingMiddleware, UserContextMiddleware)
      .forRoutes('*splat');
  }
}

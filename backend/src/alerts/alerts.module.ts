import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AlertRun } from './alert-run.entity.js';
import { AlertsService } from './alerts.service.js';
import { AlertsController } from './alerts.controller.js';
import { CallMeBotClient } from './callmebot.client.js';
import { TickerListsModule } from '../ticker-lists/ticker-lists.module.js';
import { UsersModule } from '../users/users.module.js';
import { SmaModule } from '../sma/sma.module.js';

@Module({
  imports: [TypeOrmModule.forFeature([AlertRun]), TickerListsModule, UsersModule, SmaModule],
  providers: [AlertsService, CallMeBotClient],
  controllers: [AlertsController],
})
export class AlertsModule {}

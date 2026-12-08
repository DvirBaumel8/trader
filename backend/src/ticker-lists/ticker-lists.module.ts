import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TickerList } from './ticker-list.entity.js';
import { TickerListItem } from './ticker-list-item.entity.js';
import { Instrument } from '../instruments/instrument.entity.js';
import { TickerListsService } from './ticker-lists.service.js';
import { TickerListsController } from './ticker-lists.controller.js';
import { InstrumentsModule } from '../instruments/instruments.module.js';
import { SmaModule } from '../sma/sma.module.js';
import { UsersModule } from '../users/users.module.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([TickerList, TickerListItem, Instrument]),
    InstrumentsModule,
    UsersModule,
    SmaModule,
  ],
  providers: [TickerListsService],
  controllers: [TickerListsController],
  exports: [TickerListsService],
})
export class TickerListsModule {}

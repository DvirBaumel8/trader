import { Module } from '@nestjs/common';
import { MarketDataModule } from '../market-data/market-data.module.js';
import { SmaBarsService } from './sma-bars.service.js';

@Module({
  imports: [MarketDataModule],
  providers: [SmaBarsService],
  exports: [SmaBarsService],
})
export class SmaModule {}

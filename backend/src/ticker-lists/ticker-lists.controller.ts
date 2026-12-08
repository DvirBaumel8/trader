import {
  Body, Controller, Delete, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put,
} from '@nestjs/common';
import { TickerListsService } from './ticker-lists.service.js';
import { ListNameDto, OrderIdsDto } from './dto.js';
import { AddSymbolsDto } from '../lists/add-symbols.dto.js';
import { OrderSymbolsDto } from '../lists/order.dto.js';

/** A malformed id is just a list that does not exist. */
const listId = () =>
  new ParseUUIDPipe({ exceptionFactory: () => new NotFoundException('הרשימה לא נמצאה') });

@Controller('lists')
export class TickerListsController {
  constructor(private readonly lists: TickerListsService) {}

  @Get()
  all() {
    return this.lists.all();
  }

  @Post()
  create(@Body() body: ListNameDto) {
    return this.lists.create(body.name);
  }

  /** Declared before the ':id' routes. */
  @Put('order')
  reorder(@Body() body: OrderIdsDto) {
    return this.lists.reorder(body.ids);
  }

  @Patch(':id')
  rename(@Param('id', listId()) id: string, @Body() body: ListNameDto) {
    return this.lists.rename(id, body.name);
  }

  @Delete(':id')
  async remove(@Param('id', listId()) id: string) {
    await this.lists.remove(id);
    return { ok: true };
  }

  @Post(':id/items')
  addItems(@Param('id', listId()) id: string, @Body() body: AddSymbolsDto) {
    return this.lists.addItems(id, body.symbols);
  }

  /** Declared before ':id/items/:symbol'. */
  @Put(':id/items/order')
  reorderItems(@Param('id', listId()) id: string, @Body() body: OrderSymbolsDto) {
    return this.lists.reorderItems(id, body.symbols);
  }

  @Delete(':id/items/:symbol')
  async removeItem(@Param('id', listId()) id: string, @Param('symbol') symbol: string) {
    await this.lists.removeItem(id, symbol);
    return { ok: true };
  }
}

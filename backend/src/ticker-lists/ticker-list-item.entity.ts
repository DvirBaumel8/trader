import { Column, Entity, PrimaryColumn } from 'typeorm';

/** One ticker in a list. Deleted with its list (FK ON DELETE CASCADE). */
@Entity('ticker_list_items')
export class TickerListItem {
  @PrimaryColumn('uuid')
  listId: string;

  @PrimaryColumn('uuid')
  instrumentId: string;

  /** User-chosen order, 0-based per list. */
  @Column({ type: 'int', default: 0 })
  position: number;
}

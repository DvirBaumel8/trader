import { MigrationInterface, QueryRunner } from 'typeorm';

/** Named ticker lists per user, and their items (deleted with the list). */
export class AddTickerLists1790467200000 implements MigrationInterface {
  name = 'AddTickerLists1790467200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.ticker_lists (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "userId" uuid NOT NULL,
        name varchar(40) NOT NULL,
        position int NOT NULL DEFAULT 0,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_ticker_lists_user_name" UNIQUE ("userId", name)
      );
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_ticker_lists_userId" ON public.ticker_lists ("userId");`,
    );
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.ticker_list_items (
        "listId" uuid NOT NULL REFERENCES public.ticker_lists(id) ON DELETE CASCADE,
        "instrumentId" uuid NOT NULL,
        position int NOT NULL DEFAULT 0,
        PRIMARY KEY ("listId", "instrumentId")
      );
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS public.ticker_list_items;`);
    await queryRunner.query(`DROP TABLE IF EXISTS public.ticker_lists;`);
  }
}

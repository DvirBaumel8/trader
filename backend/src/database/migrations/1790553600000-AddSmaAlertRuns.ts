import { MigrationInterface, QueryRunner } from 'typeorm';

/** One row per US session handled by the morning SMA WhatsApp job. */
export class AddSmaAlertRuns1790553600000 implements MigrationInterface {
  name = 'AddSmaAlertRuns1790553600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS public.sma_alert_runs (
        "sessionDate" date PRIMARY KEY,
        "sentAt" timestamptz NOT NULL,
        status varchar NOT NULL CHECK (status IN ('sent','failed','empty')),
        detail varchar(200)
      );
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS public.sma_alert_runs;`);
  }
}

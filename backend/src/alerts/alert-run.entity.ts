import { Column, Entity, PrimaryColumn } from 'typeorm';

/** One row per US session: the morning job has handled it (or is handling it). */
@Entity('sma_alert_runs')
export class AlertRun {
  @PrimaryColumn({ type: 'date' })
  sessionDate: string;

  @Column({ type: 'timestamptz' })
  sentAt: Date;

  @Column({ type: 'varchar' })
  status: 'sent' | 'failed' | 'empty';

  @Column({ type: 'varchar', length: 200, nullable: true })
  detail: string | null;
}

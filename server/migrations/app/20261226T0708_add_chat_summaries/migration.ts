#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/8083a1e3fb2d3c652fb79131e9ca6fe3bcc7c7f9af7a078c08e2994549626564/contract';
import endContract from '../../snapshots/8083a1e3fb2d3c652fb79131e9ca6fe3bcc7c7f9af7a078c08e2994549626564/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/f16b450a3eb9e7d027eb52168ca30376316fba3b52f6d9110b4a8a9959a72053/contract';
import startContract from '../../snapshots/f16b450a3eb9e7d027eb52168ca30376316fba3b52f6d9110b4a8a9959a72053/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, fn, primaryKey, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'chat_summaries',
        columns: [
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('text', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('up_to', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8number@1' } }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [primaryKey(['user_id'])],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);

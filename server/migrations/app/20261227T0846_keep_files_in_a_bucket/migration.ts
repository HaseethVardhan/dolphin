#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/5f2c7be9418e08a86f7ac442f4489e7dbf8c1e6ddcbb612617c024440d379b66/contract';
import startContract from '../../snapshots/5f2c7be9418e08a86f7ac442f4489e7dbf8c1e6ddcbb612617c024440d379b66/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/b3020ff95e721a3e3490bde6fbd938b49e5fff2429437d272d37316e5b898fc2/contract';
import endContract from '../../snapshots/b3020ff95e721a3e3490bde6fbd938b49e5fff2429437d272d37316e5b898fc2/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'attachments',
        column: col('deleted_at', 'timestamptz(3)', {
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'attachments',
        column: col('place', 'text', {
          notNull: true,
          default: lit('database'),
          codecRef: { codecId: 'pg/text@1' },
        }),
      }),
      this.dropNotNull({ schema: 'public', table: 'attachments', column: 'bytes' }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'attachments',
        constraint: 'attachments_place_check_a6f5167b',
        expression: sql`"place" IN ('uploading', 'database', 'bucket')`,
      }),
      this.createIndex({
        schema: 'public',
        table: 'attachments',
        index: 'attachments_deleted_2acb3e88',
        columns: ['deleted_at'],
        extras: { where: sql`(deleted_at IS NOT NULL)` },
      }),
      this.createIndex({
        schema: 'public',
        table: 'attachments',
        index: 'attachments_to_move_8d09676f',
        columns: ['id'],
        extras: { where: sql`(place = 'database')` },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);

#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/45a22aa4e69f85ee915d8bc49fa0911271779f7522352b64ee7c08c802c1024b/contract';
import endContract from '../../snapshots/45a22aa4e69f85ee915d8bc49fa0911271779f7522352b64ee7c08c802c1024b/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/b3020ff95e721a3e3490bde6fbd938b49e5fff2429437d272d37316e5b898fc2/contract';
import startContract from '../../snapshots/b3020ff95e721a3e3490bde6fbd938b49e5fff2429437d272d37316e5b898fc2/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropCheckConstraint({
        schema: 'public',
        table: 'chat_messages',
        constraint: 'chat_messages_status_check_49fd16c5',
      }),
      this.addColumn({
        schema: 'public',
        table: 'chat_messages',
        column: col('approvals', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'connections',
        column: col('always_approved', 'text[]', {
          notNull: true,
          default: lit([]),
          codecRef: { codecId: 'pg/text@1', many: true },
        }),
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'chat_messages',
        constraint: 'chat_messages_status_check_b11e2f78',
        expression: sql`"status" IN ('working', 'paused', 'waiting', 'finished', 'stopped', 'failed', 'replaced')`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'connections',
        constraint: 'connections_always_approved_elem_not_null_5d569b3e',
        expression: sql`array_position("always_approved", NULL) IS NULL`,
      }),
      this.createIndex({
        schema: 'public',
        table: 'chat_messages',
        index: 'chat_messages_waiting_4249343a',
        columns: ['user_id'],
        extras: { where: sql`(status = 'waiting')` },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);

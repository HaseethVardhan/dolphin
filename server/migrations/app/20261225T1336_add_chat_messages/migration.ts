#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/2eb1fb3308ec8a504889f6e8c91d38a50fdb6570c4968d492ebd112b224da0bb/contract';
import endContract from '../../snapshots/2eb1fb3308ec8a504889f6e8c91d38a50fdb6570c4968d492ebd112b224da0bb/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/7e7d2ba42b717c7d44c087ef920958d6926d64c1cb8c585b2dd2f99336735b1f/contract';
import startContract from '../../snapshots/7e7d2ba42b717c7d44c087ef920958d6926d64c1cb8c585b2dd2f99336735b1f/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  checkExpression,
  col,
  fn,
  lit,
  primaryKey,
  sql,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'chat_messages',
        columns: [
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('failure', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('lease_expires_at', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('position', 'BIGSERIAL', { notNull: true, codecRef: { codecId: 'pg/int8number@1' } }),
          col('recoveries', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('role', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('run_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('status', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('steps', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('text', 'text', {
            notNull: true,
            default: lit(''),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'chat_messages_role_check_207dfd80',
            sql`"role" IN ('user', 'assistant')`,
          ),
          checkExpression(
            'chat_messages_status_check_49fd16c5',
            sql`"status" IN ('working', 'paused', 'finished', 'stopped', 'failed', 'replaced')`,
          ),
        ],
      }),
      this.createIndex({
        schema: 'public',
        table: 'chat_messages',
        index: 'chat_messages_lease_1f30986d',
        columns: ['lease_expires_at'],
        extras: { where: sql`(lease_expires_at IS NOT NULL)` },
      }),
      this.createIndex({
        schema: 'public',
        table: 'chat_messages',
        index: 'chat_messages_user_id_position_idx_a9506c22',
        columns: ['user_id', { name: 'position', direction: 'desc' }],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);

#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/2eb1fb3308ec8a504889f6e8c91d38a50fdb6570c4968d492ebd112b224da0bb/contract';
import startContract from '../../snapshots/2eb1fb3308ec8a504889f6e8c91d38a50fdb6570c4968d492ebd112b224da0bb/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/bd4393077ab3b6dce469088133ba2b526eedc30a033681357a0e337b4b9e41ea/contract';
import endContract from '../../snapshots/bd4393077ab3b6dce469088133ba2b526eedc30a033681357a0e337b4b9e41ea/contract.json' with { type: 'json' };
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
        table: 'jobs',
        columns: [
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('number', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('reply_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('status', 'text', {
            notNull: true,
            default: lit('working'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('title', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'jobs_status_check_948e3c4c',
            sql`"status" IN ('working', 'ready', 'delivered', 'stopped')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'subtasks',
        columns: [
          col('brief', 'text', {
            notNull: true,
            default: lit(''),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('failure', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('job_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('kind', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('lease_expires_at', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('position', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('recoveries', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('run_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('started_at', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('status', 'text', {
            notNull: true,
            default: lit('working'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('steps', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('text', 'text', {
            notNull: true,
            default: lit(''),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('title', 'text', {
            notNull: true,
            default: lit(''),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('subtasks_kind_check_c30fb40b', sql`"kind" IN ('research', 'answer')`),
          checkExpression(
            'subtasks_status_check_7792203c',
            sql`"status" IN ('working', 'finished', 'failed')`,
          ),
        ],
      }),
      this.addUnique({
        schema: 'public',
        table: 'jobs',
        constraint: 'jobs_reply_id_number_key',
        columns: ['reply_id', 'number'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'jobs',
        index: 'jobs_open_59a13321',
        columns: ['user_id'],
        extras: { where: sql`(status IN ('working', 'ready'))` },
      }),
      this.createIndex({
        schema: 'public',
        table: 'subtasks',
        index: 'subtasks_job_id_idx_58a5bbdd',
        columns: ['job_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'subtasks',
        index: 'subtasks_lease_1f30986d',
        columns: ['lease_expires_at'],
        extras: { where: sql`(lease_expires_at IS NOT NULL)` },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'subtasks',
        foreignKey: {
          name: 'subtasks_job_id_fkey',
          columns: ['job_id'],
          references: { schema: 'public', table: 'jobs', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);

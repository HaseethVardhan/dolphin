#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/2eb1fb3308ec8a504889f6e8c91d38a50fdb6570c4968d492ebd112b224da0bb/contract';
import startContract from '../../snapshots/2eb1fb3308ec8a504889f6e8c91d38a50fdb6570c4968d492ebd112b224da0bb/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/ef76fb5eb68596015a053b0d9f1a5a5131a4fd58e9cfebe7458c0ca5152b02aa/contract';
import endContract from '../../snapshots/ef76fb5eb68596015a053b0d9f1a5a5131a4fd58e9cfebe7458c0ca5152b02aa/contract.json' with { type: 'json' };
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
        table: 'chat_summaries',
        columns: [
          col('covered_until_message_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('covered_until_position', 'int8', { codecRef: { codecId: 'pg/int8number@1' } }),
          col('summary', 'text', {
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
        constraints: [primaryKey(['user_id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'memories',
        columns: [
          col('content', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('data', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('expires_at', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('importance', 'int4', {
            notNull: true,
            default: lit(3),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('pinned', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('replaces_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('source_message_ids', 'text[]', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
          col('status', 'text', {
            notNull: true,
            default: lit('active'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('type', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'memories_source_message_ids_elem_not_null_77d43e44',
            sql`array_position("source_message_ids", NULL) IS NULL`,
          ),
          checkExpression(
            'memories_status_check_862c95be',
            sql`"status" IN ('active', 'replaced')`,
          ),
          checkExpression(
            'memories_type_check_be708955',
            sql`"type" IN ('semantic', 'episodic', 'procedural', 'prospective')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'push_tokens',
        columns: [
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('platform', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('token', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'reminders',
        columns: [
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('due_at', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('kind', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('last_run_at', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('memory_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('needs_approval', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('repeat_rule', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', {
            notNull: true,
            default: lit('pending'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('trigger_type', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['memory_id']),
          checkExpression('reminders_kind_check_f1a03220', sql`"kind" IN ('remind', 'task')`),
          checkExpression(
            'reminders_status_check_f31b3888',
            sql`"status" IN ('pending', 'waiting_approval', 'done', 'cancelled')`,
          ),
          checkExpression(
            'reminders_trigger_type_check_8e3cb5a8',
            sql`"trigger_type" IN ('time', 'topic')`,
          ),
        ],
      }),
      this.addColumn({
        schema: 'public',
        table: 'chat_messages',
        column: col('hidden_from_ai', 'bool', {
          notNull: true,
          default: lit(false),
          codecRef: { codecId: 'pg/bool@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'user_profiles',
        column: col('timezone', 'text', {
          notNull: true,
          default: lit('Asia/Kolkata'),
          codecRef: { codecId: 'pg/text@1' },
        }),
      }),
      this.addUnique({
        schema: 'public',
        table: 'push_tokens',
        constraint: 'push_tokens_token_key',
        columns: ['token'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'memories',
        index: 'memories_user_id_pinned_status_idx_ea24cf5f',
        columns: ['user_id', 'pinned', 'status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'memories',
        index: 'memories_user_id_type_status_idx_0e36263c',
        columns: ['user_id', 'type', 'status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'push_tokens',
        index: 'push_tokens_user_id_idx_6c952402',
        columns: ['user_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'reminders',
        index: 'reminders_status_due_at_idx_4934f71d',
        columns: ['status', 'due_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'reminders',
        index: 'reminders_user_id_status_idx_ad5e5afd',
        columns: ['user_id', 'status'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);

#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/38873f71fd82a8fd4d760dff1cab563a0c82733bd2996c8c803acad410d257d9/contract';
import endContract from '../../snapshots/38873f71fd82a8fd4d760dff1cab563a0c82733bd2996c8c803acad410d257d9/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/6b18e833ee7ca52aa052656d59bdf2f1297387ff6e3920482aa70e05e5d3d2e3/contract';
import startContract from '../../snapshots/6b18e833ee7ca52aa052656d59bdf2f1297387ff6e3920482aa70e05e5d3d2e3/contract.json' with { type: 'json' };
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
        table: 'account_deletions',
        columns: [
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('done_at', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('is_account', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
          col('tries', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('try_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('vendor_connection_ids', 'text[]', {
            notNull: true,
            default: lit([]),
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
        ],
        constraints: [
          primaryKey(['user_id']),
          checkExpression(
            'account_deletions_vendor_connection_ids_elem_not_null_454a94bc',
            sql`array_position("vendor_connection_ids", NULL) IS NULL`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'reported_replies',
        columns: [
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('reason', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('reply_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('user_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [primaryKey(['reply_id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'service_settings',
        columns: [
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('value', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'usage',
        columns: [
          col('day', 'date', { notNull: true, codecRef: { codecId: 'pg/date-string@1' } }),
          col('kind', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('used', 'int8', {
            notNull: true,
            default: lit('0'),
            codecRef: { codecId: 'pg/int8number@1' },
          }),
          col('user_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [primaryKey(['user_id', 'day', 'kind'])],
      }),
      this.addColumn({
        schema: 'public',
        table: 'attachments',
        column: col('scan_job', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'connections',
        column: col('mail_tried_at', 'timestamptz(3)', {
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'episode_progress',
        column: col('facts_up_to', 'int8', { codecRef: { codecId: 'pg/int8number@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'reminders',
        column: col('failures', 'int4', {
          notNull: true,
          default: lit(0),
          codecRef: { codecId: 'pg/int4@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'reminders',
        column: col('last_reply_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'user_profiles',
        column: col('agreed_at', 'timestamptz(3)', {
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'user_profiles',
        column: col('blocked_at', 'timestamptz(3)', {
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'user_profiles',
        column: col('hides_words', 'bool', {
          notNull: true,
          default: lit(false),
          codecRef: { codecId: 'pg/bool@1' },
        }),
      }),
      this.createIndex({
        schema: 'public',
        table: 'account_deletions',
        index: 'account_deletions_open_6e2217fc',
        columns: ['try_at'],
        extras: { where: sql`(done_at IS NULL)` },
      }),
      this.createIndex({
        schema: 'public',
        table: 'chat_messages',
        index: 'chat_messages_replaced_8fcbb784',
        columns: ['created_at'],
        extras: { where: sql`(status = 'replaced')` },
      }),
      this.createIndex({
        schema: 'public',
        table: 'reported_replies',
        index: 'reported_replies_user_id_created_at_idx_b562028f',
        columns: ['user_id', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'usage',
        index: 'usage_day_kind_idx_6fa40857',
        columns: ['day', 'kind'],
      }),
      this.enableRowLevelSecurity({ schema: 'public', table: 'account_deletions' }),
      this.enableRowLevelSecurity({ schema: 'public', table: 'attachments' }),
      this.enableRowLevelSecurity({ schema: 'public', table: 'audit_log' }),
      this.enableRowLevelSecurity({ schema: 'public', table: 'chat_messages' }),
      this.enableRowLevelSecurity({ schema: 'public', table: 'chat_summaries' }),
      this.enableRowLevelSecurity({ schema: 'public', table: 'connection_attempts' }),
      this.enableRowLevelSecurity({ schema: 'public', table: 'connections' }),
      this.enableRowLevelSecurity({ schema: 'public', table: 'episode_progress' }),
      this.enableRowLevelSecurity({ schema: 'public', table: 'forgotten_memories' }),
      this.enableRowLevelSecurity({ schema: 'public', table: 'jobs' }),
      this.enableRowLevelSecurity({ schema: 'public', table: 'memories' }),
      this.enableRowLevelSecurity({ schema: 'public', table: 'presence' }),
      this.enableRowLevelSecurity({ schema: 'public', table: 'push_tokens' }),
      this.enableRowLevelSecurity({ schema: 'public', table: 'reminders' }),
      this.enableRowLevelSecurity({ schema: 'public', table: 'reported_replies' }),
      this.enableRowLevelSecurity({ schema: 'public', table: 'service_settings' }),
      this.enableRowLevelSecurity({ schema: 'public', table: 'subtasks' }),
      this.enableRowLevelSecurity({ schema: 'public', table: 'usage' }),
      this.enableRowLevelSecurity({ schema: 'public', table: 'user_profiles' }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);

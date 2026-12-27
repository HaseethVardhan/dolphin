#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/45a22aa4e69f85ee915d8bc49fa0911271779f7522352b64ee7c08c802c1024b/contract';
import startContract from '../../snapshots/45a22aa4e69f85ee915d8bc49fa0911271779f7522352b64ee7c08c802c1024b/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/6b18e833ee7ca52aa052656d59bdf2f1297387ff6e3920482aa70e05e5d3d2e3/contract';
import endContract from '../../snapshots/6b18e833ee7ca52aa052656d59bdf2f1297387ff6e3920482aa70e05e5d3d2e3/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit, primaryKey, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'presence',
        columns: [
          col('here_until', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('used_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addColumn({
        schema: 'public',
        table: 'push_tokens',
        column: col('web_keys', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'user_profiles',
        column: col('muted_notifications', 'text[]', {
          notNull: true,
          default: lit([]),
          codecRef: { codecId: 'pg/text@1', many: true },
        }),
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'user_profiles',
        constraint: 'user_profiles_muted_notifications_elem_not_null_eeab2e57',
        expression: sql`array_position("muted_notifications", NULL) IS NULL`,
      }),
      this.createIndex({
        schema: 'public',
        table: 'presence',
        index: 'presence_user_id_idx_6c952402',
        columns: ['user_id'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);

#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/bd4393077ab3b6dce469088133ba2b526eedc30a033681357a0e337b4b9e41ea/contract';
import startContract from '../../snapshots/bd4393077ab3b6dce469088133ba2b526eedc30a033681357a0e337b4b9e41ea/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/f16b450a3eb9e7d027eb52168ca30376316fba3b52f6d9110b4a8a9959a72053/contract';
import endContract from '../../snapshots/f16b450a3eb9e7d027eb52168ca30376316fba3b52f6d9110b4a8a9959a72053/contract.json' with { type: 'json' };
import { Migration, MigrationCLI } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createIndex({
        schema: 'public',
        table: 'jobs',
        index: 'jobs_user_id_created_at_idx_b562028f',
        columns: ['user_id', 'created_at'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);

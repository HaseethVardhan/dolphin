#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/2220ab818cadb1e36b2ab1002fde391646d3e2c830ca6e785acbfa94262a2a18/contract';
import startContract from '../../snapshots/2220ab818cadb1e36b2ab1002fde391646d3e2c830ca6e785acbfa94262a2a18/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/aeb41dafa59a03c77859d42ccd83616b6df3cb5cc2fbfa4ae01ff6b611d981f0/contract';
import endContract from '../../snapshots/aeb41dafa59a03c77859d42ccd83616b6df3cb5cc2fbfa4ae01ff6b611d981f0/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'chat_messages',
        column: col('call_seconds', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);

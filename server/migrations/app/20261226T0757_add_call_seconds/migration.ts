#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/06f59fe33a18390c04c9068ba3e73dd306a8edad4a113b642e790cd68190f9d7/contract';
import endContract from '../../snapshots/06f59fe33a18390c04c9068ba3e73dd306a8edad4a113b642e790cd68190f9d7/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/8083a1e3fb2d3c652fb79131e9ca6fe3bcc7c7f9af7a078c08e2994549626564/contract';
import startContract from '../../snapshots/8083a1e3fb2d3c652fb79131e9ca6fe3bcc7c7f9af7a078c08e2994549626564/contract.json' with { type: 'json' };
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

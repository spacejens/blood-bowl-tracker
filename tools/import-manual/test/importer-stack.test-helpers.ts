/// <reference types="node" />
import type { ApiClient } from '@blood-bowl-tracker/api-client';
import { API_CLIENT, ApiClientModule } from '@blood-bowl-tracker/api-client';
import { ApiServerModule } from '@blood-bowl-tracker/api-server';
import type { Db } from '@blood-bowl-tracker/db';
import { DB, DbModule, sql } from '@blood-bowl-tracker/db';
import { closeTestDb } from '@blood-bowl-tracker/db/test-helpers';
import type { INestApplication } from '@nestjs/common';
import { ExpressAdapter } from '@nestjs/platform-express';
import type { TestingModule } from '@nestjs/testing';
import { Test } from '@nestjs/testing';

import { BatchCatalogService } from '../src/batches/batch-catalog.service';
import { BatchRunnerService } from '../src/batches/batch-runner.service';
import { BatchesModule } from '../src/batches/batches.module';
import { ManualImportModule } from '../src/import/manual-import.module';
import { ManualImportService } from '../src/import/manual-import.service';

/** The bearer token the in-process api-server accepts from this suite. */
const E2E_API_TOKEN = 'import-manual-e2e-token';

/** The token variable's value before the stack set it, restored on stop. */
let previousApiToken: string | undefined;

/** A real api-server over HTTP, the real manual importer and a client. */
export interface ImporterStack {
  server: INestApplication;
  importers: TestingModule;
  db: Db;
  client: ApiClient;
  manual: ManualImportService;
  batches: BatchRunnerService;
  catalog: BatchCatalogService;
}

/**
 * Serves the real ApiServerModule on an ephemeral port against `databaseUrl`
 * and builds the real ManualImportModule against it through
 * ApiClientModule, so every call goes through the same client, RPC router
 * and contract as a production import.
 */
export async function startImporterStack(
  databaseUrl: string,
): Promise<ImporterStack> {
  // ApiTokenAuthService reads the importer tokens from the environment.
  previousApiToken = process.env.IMPORT_MANUAL_API_TOKEN;
  process.env.IMPORT_MANUAL_API_TOKEN = E2E_API_TOKEN;
  const serverModule = await Test.createTestingModule({
    imports: [
      DbModule.forRootAsync({ useFactory: () => databaseUrl }),
      ApiServerModule,
    ],
  }).compile();
  // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- Nest types its options as a class but documents a plain object
  const server = serverModule.createNestApplication(new ExpressAdapter(), {
    logger: false,
  });
  await server.listen(0, '127.0.0.1');
  const importers = await Test.createTestingModule({
    imports: [
      ApiClientModule.forRoot({
        baseUrl: await server.getUrl(),
        apiToken: E2E_API_TOKEN,
      }),
      ManualImportModule,
      BatchesModule,
    ],
  }).compile();
  return {
    server,
    importers,
    db: serverModule.get<Db>(DB),
    client: importers.get<ApiClient>(API_CLIENT),
    manual: importers.get(ManualImportService),
    batches: importers.get(BatchRunnerService),
    catalog: importers.get(BatchCatalogService),
  };
}

/** Closes the importers, the server and the server's database connection. */
export async function stopImporterStack(stack: ImporterStack): Promise<void> {
  await stack.importers.close();
  await stack.server.close();
  await closeTestDb(stack.db);
  if (previousApiToken === undefined) {
    delete process.env.IMPORT_MANUAL_API_TOKEN;
  } else {
    process.env.IMPORT_MANUAL_API_TOKEN = previousApiToken;
  }
}

/**
 * Every game_data table, current and history, and every game_events table,
 * as each row's full JSON, sorted so row order does not matter. A game_data
 * table is keyed by its bare name, a game_events table by
 * `game_events.<name>`. Timestamps are included on purpose: an unchanged
 * re-run must not touch them either, nor publish any event.
 */
export async function snapshotGameData(
  db: Db,
): Promise<Record<string, string[]>> {
  const tables = await db.execute<{ table_schema: string; table_name: string }>(
    sql`select table_schema, table_name from information_schema.tables
        where table_schema in ('game_data', 'game_events')
          and table_type = 'BASE TABLE'
        order by table_schema, table_name`,
  );
  const snapshot: Record<string, string[]> = {};
  for (const { table_schema: schema, table_name: table } of tables) {
    const rows = await db.execute<{ row: string }>(
      sql`select to_jsonb(t)::text as row from ${sql.identifier(schema)}.${sql.identifier(table)} t`,
    );
    const key = schema === 'game_data' ? table : `${schema}.${table}`;
    snapshot[key] = rows.map((r) => r.row).sort();
  }
  return snapshot;
}

/** Row count of every `*_history` table, for a readable first assertion. */
export function historyCounts(
  snapshot: Record<string, string[]>,
): Record<string, number> {
  return Object.fromEntries(
    Object.entries(snapshot)
      .filter(([table]) => table.endsWith('_history'))
      .map(([table, rows]) => [table, rows.length]),
  );
}

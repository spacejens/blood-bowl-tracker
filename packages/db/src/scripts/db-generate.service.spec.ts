import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DbGenerateService } from './db-generate.service.js';

vi.mock('node:child_process', async () =>
  (
    await import('./child-process-mock.test-helpers.js')
  ).childProcessModuleMock(),
);

import type { ChildProcessMocks } from './child-process-mock.test-helpers.js';
import {
  installChildProcessMocks,
  resetChildProcessMocks,
} from './child-process-mock.test-helpers.js';

function writeSnapshot(
  folder: string,
  tables: { schema: string; name: string }[],
) {
  mkdirSync(folder, { recursive: true });
  writeFileSync(
    join(folder, 'snapshot.json'),
    JSON.stringify({
      ddl: tables.map((t) => ({
        entityType: 'tables',
        schema: t.schema,
        name: t.name,
      })),
    }),
  );
}

function writeDiffSnapshot(
  folder: string,
  deltas: {
    op: string;
    row: { entityType: string; schema: string; name: string };
  }[],
) {
  mkdirSync(folder, { recursive: true });
  writeFileSync(
    join(folder, 'snapshot.json'),
    JSON.stringify({ type: 'diff', version: '9', deltas }),
  );
}

describe('DbGenerateService', () => {
  let service: DbGenerateService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [DbGenerateService],
    }).compile();
    service = moduleRef.get(DbGenerateService);
  });

  describe('buildTriggerSql', () => {
    it('builds DROP+CREATE statements for both the versioning and set_updated_at triggers', () => {
      const result = service.buildTriggerSql('game_data', 'coaches');
      expect(result).toContain(
        'DROP TRIGGER IF EXISTS coaches_versioning ON "game_data"."coaches";',
      );
      expect(result).toContain('CREATE TRIGGER coaches_versioning');
      expect(result).toContain("'history_period', 'game_data.coaches_history'");
      expect(result).toContain(
        "true, true, true, false, true, 'history_version'",
      );
      expect(result).toContain(
        'DROP TRIGGER IF EXISTS coaches_set_updated_at ON "game_data"."coaches";',
      );
      expect(result).toContain('CREATE TRIGGER coaches_set_updated_at');
      expect(result).toContain('EXECUTE PROCEDURE set_updated_at();');
      expect(result).toContain('--> statement-breakpoint');
    });
  });

  describe('findNewHistoryTables', () => {
    let dir: string;

    afterEach(() => {
      if (dir) rmSync(dir, { recursive: true, force: true });
    });

    it('returns history tables present in the new snapshot but not the previous one', () => {
      dir = mkdtempSync(join(tmpdir(), 'db-generate-'));
      const previous = join(dir, '20260101000000_previous');
      const next = join(dir, '20260102000000_next');
      writeSnapshot(previous, [{ schema: 'game_data', name: 'coaches' }]);
      writeSnapshot(next, [
        { schema: 'game_data', name: 'coaches' },
        { schema: 'game_data', name: 'coaches_history' },
        { schema: 'game_data', name: 'races' },
      ]);

      expect(service.findNewHistoryTables(previous, next)).toEqual([
        'game_data.coaches_history',
      ]);
    });

    it('treats every history table as new when there is no previous snapshot', () => {
      dir = mkdtempSync(join(tmpdir(), 'db-generate-'));
      const next = join(dir, '20260101000000_first');
      writeSnapshot(next, [
        { schema: 'game_data', name: 'coaches' },
        { schema: 'game_data', name: 'coaches_history' },
      ]);

      expect(service.findNewHistoryTables(undefined, next)).toEqual([
        'game_data.coaches_history',
      ]);
    });

    it('ignores non-history tables that are new', () => {
      dir = mkdtempSync(join(tmpdir(), 'db-generate-'));
      const previous = join(dir, '20260101000000_previous');
      const next = join(dir, '20260102000000_next');
      writeSnapshot(previous, []);
      writeSnapshot(next, [{ schema: 'game_data', name: 'races' }]);

      expect(service.findNewHistoryTables(previous, next)).toEqual([]);
    });

    it('treats a folder with no snapshot.json as having no tables', () => {
      dir = mkdtempSync(join(tmpdir(), 'db-generate-'));
      const previous = join(dir, '20260101000000_previous');
      const next = join(dir, '20260102000000_next');
      mkdirSync(previous, { recursive: true });
      writeSnapshot(next, [{ schema: 'game_data', name: 'coaches_history' }]);

      expect(service.findNewHistoryTables(previous, next)).toEqual([
        'game_data.coaches_history',
      ]);
    });

    it('ignores snapshot entries whose entityType is not tables', () => {
      dir = mkdtempSync(join(tmpdir(), 'db-generate-'));
      const previous = join(dir, '20260101000000_previous');
      const next = join(dir, '20260102000000_next');
      writeSnapshot(previous, []);
      mkdirSync(next, { recursive: true });
      writeFileSync(
        join(next, 'snapshot.json'),
        JSON.stringify({
          ddl: [
            {
              entityType: 'indexes',
              schema: 'game_data',
              name: 'coaches_history',
            },
          ],
        }),
      );

      expect(service.findNewHistoryTables(previous, next)).toEqual([]);
    });

    it('reads new history tables from the create deltas of a diff snapshot', () => {
      dir = mkdtempSync(join(tmpdir(), 'db-generate-'));
      const previous = join(dir, '20260101000000_previous');
      const next = join(dir, '20260102000000_next');
      writeDiffSnapshot(previous, []);
      writeDiffSnapshot(next, [
        {
          op: 'create',
          row: { entityType: 'tables', schema: 'game_data', name: 'coaches' },
        },
        {
          op: 'create',
          row: {
            entityType: 'tables',
            schema: 'game_data',
            name: 'coaches_history',
          },
        },
      ]);

      expect(service.findNewHistoryTables(previous, next)).toEqual([
        'game_data.coaches_history',
      ]);
    });

    it('ignores diff deltas that do not create a history table', () => {
      dir = mkdtempSync(join(tmpdir(), 'db-generate-'));
      const next = join(dir, '20260102000000_next');
      writeDiffSnapshot(next, [
        {
          op: 'drop',
          row: {
            entityType: 'tables',
            schema: 'game_data',
            name: 'races_history',
          },
        },
        {
          op: 'create',
          row: {
            entityType: 'columns',
            schema: 'game_data',
            name: 'coaches_history',
          },
        },
      ]);

      expect(service.findNewHistoryTables(undefined, next)).toEqual([]);
    });

    it('treats a previous diff snapshot without ddl as having no tables', () => {
      dir = mkdtempSync(join(tmpdir(), 'db-generate-'));
      const previous = join(dir, '20260101000000_previous');
      const next = join(dir, '20260102000000_next');
      writeDiffSnapshot(previous, []);
      writeSnapshot(next, [{ schema: 'game_data', name: 'coaches_history' }]);

      expect(service.findNewHistoryTables(previous, next)).toEqual([
        'game_data.coaches_history',
      ]);
    });
  });

  describe('hasMigrationName', () => {
    it('accepts --name followed by a value', () => {
      expect(service.hasMigrationName(['--name', 'add_players_table'])).toBe(
        true,
      );
    });

    it('accepts --name=value', () => {
      expect(service.hasMigrationName(['--name=add_players_table'])).toBe(true);
    });

    it('accepts --name among other passthrough args', () => {
      expect(
        service.hasMigrationName(['--config', 'x', '--name', 'add_players']),
      ).toBe(true);
    });

    it('rejects args with no --name at all', () => {
      expect(service.hasMigrationName([])).toBe(false);
      expect(service.hasMigrationName(['--config', 'drizzle.config.ts'])).toBe(
        false,
      );
    });

    it('rejects --name with a missing value', () => {
      expect(service.hasMigrationName(['--name'])).toBe(false);
    });

    it('rejects --name followed by another flag instead of a value', () => {
      expect(service.hasMigrationName(['--name', '--config'])).toBe(false);
    });

    it('rejects an empty --name value', () => {
      expect(service.hasMigrationName(['--name', ''])).toBe(false);
      expect(service.hasMigrationName(['--name', '   '])).toBe(false);
      expect(service.hasMigrationName(['--name='])).toBe(false);
      expect(service.hasMigrationName(['--name=   '])).toBe(false);
    });
  });

  describe('rewriteHistoryDropColumns', () => {
    it('rewrites a DROP COLUMN on a history table to DROP NOT NULL', () => {
      const sql =
        'ALTER TABLE "game_data"."coaches_history" DROP COLUMN "nickname";';
      expect(service.rewriteHistoryDropColumns(sql)).toBe(
        'ALTER TABLE "game_data"."coaches_history" ALTER COLUMN "nickname" DROP NOT NULL;',
      );
    });

    it('leaves DROP COLUMN on a non-history (tracked) table untouched', () => {
      const sql = 'ALTER TABLE "game_data"."coaches" DROP COLUMN "nickname";';
      expect(service.rewriteHistoryDropColumns(sql)).toBe(sql);
    });

    it('rewrites every history DROP COLUMN across a multi-statement migration', () => {
      const sql =
        'ALTER TABLE "game_data"."coaches" DROP COLUMN "nickname";--> statement-breakpoint\n' +
        'ALTER TABLE "game_data"."coaches_history" DROP COLUMN "nickname";--> statement-breakpoint\n' +
        'ALTER TABLE "game_data"."teams_history" DROP COLUMN "motto";';
      expect(service.rewriteHistoryDropColumns(sql)).toBe(
        'ALTER TABLE "game_data"."coaches" DROP COLUMN "nickname";--> statement-breakpoint\n' +
          'ALTER TABLE "game_data"."coaches_history" ALTER COLUMN "nickname" DROP NOT NULL;--> statement-breakpoint\n' +
          'ALTER TABLE "game_data"."teams_history" ALTER COLUMN "motto" DROP NOT NULL;',
      );
    });
  });

  describe('rewriteHistorySetNotNull', () => {
    it('removes a SET NOT NULL statement on a history table', () => {
      const sql =
        'ALTER TABLE "game_data"."competitions_history" ALTER COLUMN "start_date" SET NOT NULL;';
      expect(service.rewriteHistorySetNotNull(sql)).toBe('');
    });

    it('removes the history statement without leaving a dangling or doubled breakpoint', () => {
      const sql =
        'ALTER TABLE "game_data"."competitions" ALTER COLUMN "start_date" SET NOT NULL;--> statement-breakpoint\n' +
        'ALTER TABLE "game_data"."competitions_history" ALTER COLUMN "start_date" SET NOT NULL;';
      expect(service.rewriteHistorySetNotNull(sql)).toBe(
        'ALTER TABLE "game_data"."competitions" ALTER COLUMN "start_date" SET NOT NULL;',
      );
    });

    it('removes a history statement from the middle of a multi-statement migration', () => {
      const sql =
        'ALTER TABLE "game_data"."coaches" ALTER COLUMN "name" SET NOT NULL;--> statement-breakpoint\n' +
        'ALTER TABLE "game_data"."coaches_history" ALTER COLUMN "name" SET NOT NULL;--> statement-breakpoint\n' +
        'ALTER TABLE "game_data"."teams" ALTER COLUMN "motto" SET NOT NULL;';
      expect(service.rewriteHistorySetNotNull(sql)).toBe(
        'ALTER TABLE "game_data"."coaches" ALTER COLUMN "name" SET NOT NULL;--> statement-breakpoint\n' +
          'ALTER TABLE "game_data"."teams" ALTER COLUMN "motto" SET NOT NULL;',
      );
      expect(service.rewriteHistorySetNotNull(sql)).not.toContain(
        '--> statement-breakpoint\n--> statement-breakpoint',
      );
    });

    it('leaves a SET NOT NULL on a non-history (tracked) table untouched', () => {
      const sql =
        'ALTER TABLE "game_data"."coaches" ALTER COLUMN "name" SET NOT NULL;';
      expect(service.rewriteHistorySetNotNull(sql)).toBe(sql);
    });

    it('removes a history statement that has surrounding whitespace', () => {
      const sql =
        'ALTER TABLE "game_data"."coaches" ALTER COLUMN "name" SET NOT NULL;--> statement-breakpoint\n' +
        'ALTER TABLE "game_data"."coaches_history" ALTER COLUMN "name" SET NOT NULL;\n';
      expect(service.rewriteHistorySetNotNull(sql)).toBe(
        'ALTER TABLE "game_data"."coaches" ALTER COLUMN "name" SET NOT NULL;',
      );
    });

    it('keeps a statement that merely contains a history SET NOT NULL', () => {
      const prefixed =
        'SELECT 1; ALTER TABLE "game_data"."coaches_history" ALTER COLUMN "name" SET NOT NULL;';
      const suffixed =
        'ALTER TABLE "game_data"."coaches_history" ALTER COLUMN "name" SET NOT NULL; SELECT 1;';
      expect(service.rewriteHistorySetNotNull(prefixed)).toBe(prefixed);
      expect(service.rewriteHistorySetNotNull(suffixed)).toBe(suffixed);
    });

    it('returns sql unchanged when there is no history SET NOT NULL statement', () => {
      const sql =
        'ALTER TABLE "game_data"."coaches_history" DROP COLUMN "nickname";';
      expect(service.rewriteHistorySetNotNull(sql)).toBe(sql);
    });
  });

  describe('rewriteHistoryAddColumnNotNull', () => {
    it('drops the trailing NOT NULL from an ADD COLUMN on a history table', () => {
      const sql =
        'ALTER TABLE "game_data"."matches_history" ADD COLUMN "name" varchar(255) NOT NULL;';
      expect(service.rewriteHistoryAddColumnNotNull(sql)).toBe(
        'ALTER TABLE "game_data"."matches_history" ADD COLUMN "name" varchar(255);',
      );
    });

    it('drops the NOT NULL but keeps an enum type and a default', () => {
      const sql =
        'ALTER TABLE "game_data"."trophies_history" ADD COLUMN "award_rule_kind" ' +
        '"game_data"."trophy_award_rule_kind" DEFAULT \'direct_source\' NOT NULL;';
      expect(service.rewriteHistoryAddColumnNotNull(sql)).toBe(
        'ALTER TABLE "game_data"."trophies_history" ADD COLUMN "award_rule_kind" ' +
          '"game_data"."trophy_award_rule_kind" DEFAULT \'direct_source\';',
      );
    });

    it('leaves the tracked table’s own ADD COLUMN NOT NULL untouched', () => {
      const sql =
        'ALTER TABLE "game_data"."matches" ADD COLUMN "name" varchar(255) NOT NULL;';
      expect(service.rewriteHistoryAddColumnNotNull(sql)).toBe(sql);
    });

    it('rewrites only the history statements of a multi-statement migration', () => {
      const sql =
        'ALTER TABLE "game_data"."matches" ADD COLUMN "name" varchar(255) NOT NULL;--> statement-breakpoint\n' +
        'ALTER TABLE "game_data"."matches_history" ADD COLUMN "name" varchar(255) NOT NULL;--> statement-breakpoint\n' +
        'ALTER TABLE "game_data"."matches_history" ADD COLUMN "note" varchar(255);';
      expect(service.rewriteHistoryAddColumnNotNull(sql)).toBe(
        'ALTER TABLE "game_data"."matches" ADD COLUMN "name" varchar(255) NOT NULL;--> statement-breakpoint\n' +
          'ALTER TABLE "game_data"."matches_history" ADD COLUMN "name" varchar(255);--> statement-breakpoint\n' +
          'ALTER TABLE "game_data"."matches_history" ADD COLUMN "note" varchar(255);',
      );
    });

    it('rewrites a history ADD COLUMN that has surrounding whitespace', () => {
      const sql =
        'ALTER TABLE "game_data"."coaches" ADD COLUMN "x" text;--> statement-breakpoint\n' +
        '\nALTER TABLE "game_data"."coaches_history" ADD COLUMN "x" text NOT NULL;\n';
      expect(service.rewriteHistoryAddColumnNotNull(sql)).toBe(
        'ALTER TABLE "game_data"."coaches" ADD COLUMN "x" text;--> statement-breakpoint\n' +
          '\nALTER TABLE "game_data"."coaches_history" ADD COLUMN "x" text;\n',
      );
    });

    it('keeps a statement that merely contains a history ADD COLUMN NOT NULL', () => {
      const prefixed =
        'SELECT 1; ALTER TABLE "game_data"."coaches_history" ADD COLUMN "x" text NOT NULL;';
      const suffixed =
        'ALTER TABLE "game_data"."coaches_history" ADD COLUMN "x" text NOT NULL; SELECT 1;';
      expect(service.rewriteHistoryAddColumnNotNull(prefixed)).toBe(prefixed);
      expect(service.rewriteHistoryAddColumnNotNull(suffixed)).toBe(suffixed);
    });

    it('returns sql unchanged when no history ADD COLUMN is NOT NULL', () => {
      const sql =
        'ALTER TABLE "game_data"."matches_history" ADD COLUMN "note" varchar(255);';
      expect(service.rewriteHistoryAddColumnNotNull(sql)).toBe(sql);
    });
  });

  describe('rewriteNewHistoryTableCreate', () => {
    const createBlock =
      'CREATE TABLE "game_data"."coaches_history" (\n' +
      '\t"id" integer,\n' +
      '\t"name" varchar(255) NOT NULL,\n' +
      '\t"created_at" timestamp with time zone NOT NULL,\n' +
      '\t"updated_at" timestamp with time zone NOT NULL,\n' +
      '\t"history_version" integer,\n' +
      '\t"history_period" tstzrange NOT NULL,\n' +
      '\tCONSTRAINT "coaches_history_pkey" PRIMARY KEY("id","history_version")\n' +
      ');';
    const fkStatement =
      'ALTER TABLE "game_data"."coaches_history" ADD CONSTRAINT ' +
      '"coaches_history_id_coaches_id_fkey" FOREIGN KEY ("id") ' +
      'REFERENCES "game_data"."coaches"("id");';

    it('replaces the explicit CREATE TABLE with a LIKE clause', () => {
      const result = service.rewriteNewHistoryTableCreate(
        createBlock,
        'game_data',
        'coaches',
      );
      expect(result).toBe(
        'CREATE TABLE "game_data"."coaches_history" (LIKE "game_data"."coaches");',
      );
    });

    it("removes drizzle-kit's generated self-FK statement and its breakpoint", () => {
      const sql =
        createBlock +
        '--> statement-breakpoint\n' +
        fkStatement +
        '--> statement-breakpoint\n' +
        'CREATE TRIGGER x;';
      const result = service.rewriteNewHistoryTableCreate(
        sql,
        'game_data',
        'coaches',
      );
      expect(result).not.toContain('coaches_history_id_coaches_id_fkey');
      expect(result).not.toContain('FOREIGN KEY ("id")');
      expect(result).toContain(
        'CREATE TABLE "game_data"."coaches_history" (LIKE "game_data"."coaches");',
      );
      expect(result).toContain('CREATE TRIGGER x;');
      // no doubled or dangling breakpoint left behind
      expect(result).not.toContain(
        '--> statement-breakpoint\n--> statement-breakpoint',
      );
    });

    it('keeps every other statement exactly when removing the self-FK', () => {
      const sql =
        createBlock +
        '--> statement-breakpoint\n' +
        fkStatement +
        '--> statement-breakpoint\n' +
        'CREATE TRIGGER x;';
      expect(
        service.rewriteNewHistoryTableCreate(sql, 'game_data', 'coaches'),
      ).toBe(
        'CREATE TABLE "game_data"."coaches_history" (LIKE "game_data"."coaches");' +
          '--> statement-breakpoint\n' +
          'CREATE TRIGGER x;',
      );
    });

    it('removes a hashed self-FK constraint name for a long table name', () => {
      const sql =
        'ALTER TABLE "game_data"."tournaments_external_ids_history" ADD CONSTRAINT ' +
        '"tournaments_external_ids_hi_Ab12CdEfGh34_fkey" FOREIGN KEY ("id") ' +
        'REFERENCES "game_data"."tournaments_external_ids"("id");';
      const result = service.rewriteNewHistoryTableCreate(
        sql,
        'game_data',
        'tournaments_external_ids',
      );
      expect(result).not.toContain('FOREIGN KEY ("id")');
    });

    it('takes regular expression characters in a table name literally', () => {
      const sql = createBlock.replaceAll('coaches', 'coXches');

      expect(
        service.rewriteNewHistoryTableCreate(sql, 'game_data', 'co.ches'),
      ).toBe(sql);
    });
  });

  describe('appendMigrationStatements', () => {
    it('appends with exactly one breakpoint when sql ends with a normal statement', () => {
      const sql =
        'ALTER TABLE "game_data"."coaches_history" ADD COLUMN "x" text;';
      const statements =
        'ALTER TABLE "game_data"."coaches_history" ADD CONSTRAINT "coaches_history_pkey" PRIMARY KEY ("id", "history_version");';
      const result = service.appendMigrationStatements(sql, statements);
      expect(result).toBe(`${sql}\n--> statement-breakpoint\n${statements}\n`);
      expect((result.match(/--> statement-breakpoint/gv) ?? []).length).toBe(1);
    });

    it('normalizes a dangling trailing breakpoint before appending, leaving exactly one', () => {
      const sql =
        'ALTER TABLE "game_data"."zzz_verify_history" ALTER COLUMN "note" DROP NOT NULL;--> statement-breakpoint\n';
      const statements =
        'ALTER TABLE "game_data"."zzz_verify_b_history" ADD CONSTRAINT "zzz_verify_b_history_pkey" PRIMARY KEY ("id", "history_version");';
      const result = service.appendMigrationStatements(sql, statements);
      expect(result).not.toContain(
        '--> statement-breakpoint\n\n--> statement-breakpoint',
      );
      expect((result.match(/--> statement-breakpoint/gv) ?? []).length).toBe(1);
      expect(result).toBe(
        'ALTER TABLE "game_data"."zzz_verify_history" ALTER COLUMN "note" DROP NOT NULL;' +
          `\n--> statement-breakpoint\n${statements}\n`,
      );
    });

    it('normalizes a dangling trailing breakpoint followed by a blank line before appending', () => {
      const sql =
        'ALTER TABLE "game_data"."zzz_verify_history" ALTER COLUMN "note" DROP NOT NULL;--> statement-breakpoint\n\n';
      const statements = 'CREATE TRIGGER x;';
      const result = service.appendMigrationStatements(sql, statements);
      expect(result).not.toContain(
        '--> statement-breakpoint\n\n--> statement-breakpoint',
      );
      expect((result.match(/--> statement-breakpoint/gv) ?? []).length).toBe(1);
      expect(result).toBe(
        'ALTER TABLE "game_data"."zzz_verify_history" ALTER COLUMN "note" DROP NOT NULL;' +
          `\n--> statement-breakpoint\n${statements}\n`,
      );
    });

    it('keeps a breakpoint that is not at the end of the sql', () => {
      const sql =
        'SELECT 1;--> statement-breakpoint\nSELECT 2;--> statement-breakpoint\n';
      expect(service.appendMigrationStatements(sql, 'SELECT 3;')).toBe(
        'SELECT 1;--> statement-breakpoint\nSELECT 2;\n--> statement-breakpoint\nSELECT 3;\n',
      );
    });

    it('collapses several dangling trailing breakpoints into one', () => {
      const sql =
        'SELECT 1;--> statement-breakpoint\n--> statement-breakpoint\n';
      expect(service.appendMigrationStatements(sql, 'SELECT 3;')).toBe(
        'SELECT 1;\n--> statement-breakpoint\nSELECT 3;\n',
      );
    });

    it('trims a plain trailing newline (with no breakpoint marker) before appending', () => {
      const sql =
        'ALTER TABLE "game_data"."zzz_verify_history" ALTER COLUMN "note" DROP NOT NULL;\n';
      const statements = 'CREATE TRIGGER x;';
      const result = service.appendMigrationStatements(sql, statements);
      expect(result).toBe(
        'ALTER TABLE "game_data"."zzz_verify_history" ALTER COLUMN "note" DROP NOT NULL;' +
          `\n--> statement-breakpoint\n${statements}\n`,
      );
    });

    it('returns sql unchanged when statements is empty', () => {
      const sql =
        'ALTER TABLE "game_data"."coaches_history" ADD COLUMN "x" text;';
      expect(service.appendMigrationStatements(sql, '')).toBe(sql);
    });
  });

  describe('buildNewHistoryTableConstraintsSql', () => {
    it('emits a PK on (id, history_version) and a deferrable self-FK', () => {
      const result = service.buildNewHistoryTableConstraintsSql(
        'game_data',
        'coaches',
      );
      expect(result).toContain(
        'ALTER TABLE "game_data"."coaches_history" ADD CONSTRAINT ' +
          '"coaches_history_pkey" PRIMARY KEY ("id", "history_version");',
      );
      expect(result).toContain(
        'ALTER TABLE "game_data"."coaches_history" ADD CONSTRAINT ' +
          '"coaches_history_id_fkey" FOREIGN KEY ("id") REFERENCES ' +
          '"game_data"."coaches"("id") DEFERRABLE INITIALLY DEFERRED;',
      );
      expect(result).toContain('--> statement-breakpoint');
    });
  });

  describe('generate', () => {
    const createBlockSql =
      'CREATE TABLE "game_data"."coaches_history" (\n' +
      '\t"id" integer,\n' +
      '\t"name" varchar(255) NOT NULL,\n' +
      '\t"history_version" integer,\n' +
      '\t"history_period" tstzrange NOT NULL,\n' +
      '\tCONSTRAINT "coaches_history_pkey" PRIMARY KEY("id","history_version")\n' +
      ');--> statement-breakpoint\n' +
      'ALTER TABLE "game_data"."coaches_history" ADD CONSTRAINT ' +
      '"coaches_history_id_coaches_id_fkey" FOREIGN KEY ("id") ' +
      'REFERENCES "game_data"."coaches"("id");';

    let root: string;
    let migrationsDir: string;
    let childProcess: ChildProcessMocks;

    beforeEach(() => {
      root = mkdtempSync(join(tmpdir(), 'db-generate-root-'));
      migrationsDir = join(root, 'migrations');
      mkdirSync(migrationsDir, { recursive: true });
      childProcess = installChildProcessMocks();
      vi.spyOn(console, 'log').mockImplementation(() => undefined);
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    afterEach(() => {
      rmSync(root, { recursive: true, force: true });
      resetChildProcessMocks();
      vi.restoreAllMocks();
    });

    function addMigration(name: string, sql: string): string {
      const folder = join(migrationsDir, name);
      mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, 'migration.sql'), sql);
      return folder;
    }

    it('rewrites the new migration folder produced by drizzle-kit', () => {
      const previous = addMigration('20260101000000_previous', 'SELECT 1;');
      writeSnapshot(previous, [{ schema: 'game_data', name: 'coaches' }]);
      childProcess.execFileSync.mockImplementation(() => {
        const next = addMigration('20260102000000_next', createBlockSql);
        writeSnapshot(next, [
          { schema: 'game_data', name: 'coaches' },
          { schema: 'game_data', name: 'coaches_history' },
        ]);
        return '';
      });

      service.generate(['--name', 'add_coaches'], root);

      expect(childProcess.execFileSync).toHaveBeenCalledWith(
        'drizzle-kit',
        ['generate', '--name', 'add_coaches'],
        { cwd: root, stdio: 'inherit' },
      );
      const written = readFileSync(
        join(migrationsDir, '20260102000000_next', 'migration.sql'),
        'utf-8',
      );
      expect(written).toContain(
        'CREATE TABLE "game_data"."coaches_history" (LIKE "game_data"."coaches");',
      );
      expect(written).not.toContain('coaches_history_id_coaches_id_fkey');
      expect(written).toContain(
        'ADD CONSTRAINT "coaches_history_pkey" PRIMARY KEY ("id", "history_version");',
      );
      expect(written).toContain(
        'ADD CONSTRAINT "coaches_history_id_fkey" FOREIGN KEY ("id") REFERENCES "game_data"."coaches"("id") DEFERRABLE INITIALLY DEFERRED;',
      );
      expect(written).toContain('CREATE TRIGGER coaches_versioning');
      expect(written).toContain('CREATE TRIGGER coaches_set_updated_at');
      expect(console.log).toHaveBeenCalledWith(
        'Rewrote history-table DDL (LIKE + PK/FK + triggers) for: game_data.coaches_history',
      );
    });

    it('treats a not-yet-created migrations directory as having no prior folders', () => {
      rmSync(migrationsDir, { recursive: true, force: true });
      const sql =
        'ALTER TABLE "game_data"."coaches" ADD COLUMN "nickname" text;';
      childProcess.execFileSync.mockImplementation(() => {
        const first = addMigration('20260101000000_first', sql);
        writeSnapshot(first, [{ schema: 'game_data', name: 'coaches' }]);
        return '';
      });

      service.generate(['--name', 'add_nickname'], root);

      expect(
        readFileSync(
          join(migrationsDir, '20260101000000_first', 'migration.sql'),
          'utf-8',
        ),
      ).toBe(sql);
    });

    it('leaves a new migration untouched when it needs no history rewriting', () => {
      const sql =
        'ALTER TABLE "game_data"."coaches" ADD COLUMN "nickname" text;';
      childProcess.execFileSync.mockImplementation(() => {
        const first = addMigration('20260101000000_first', sql);
        writeSnapshot(first, [{ schema: 'game_data', name: 'coaches' }]);
        return '';
      });

      service.generate(['--name', 'add_nickname'], root);

      expect(
        readFileSync(
          join(migrationsDir, '20260101000000_first', 'migration.sql'),
          'utf-8',
        ),
      ).toBe(sql);
      expect(console.log).not.toHaveBeenCalled();
    });

    it('does not rewrite migration folders that already existed', () => {
      const oldSql =
        'ALTER TABLE "game_data"."coaches_history" DROP COLUMN "nickname";';
      const existing = addMigration('20260101000000_existing', oldSql);
      writeSnapshot(existing, [{ schema: 'game_data', name: 'coaches' }]);
      childProcess.execFileSync.mockImplementation(() => {
        const next = addMigration('20260102000000_next', 'SELECT 1;');
        writeSnapshot(next, [{ schema: 'game_data', name: 'coaches' }]);
        return '';
      });

      service.generate(['--name', 'noop'], root);

      expect(readFileSync(join(existing, 'migration.sql'), 'utf-8')).toBe(
        oldSql,
      );
    });

    it('compares the new snapshot with the folder just before it', () => {
      const previous = addMigration('20260101000000_previous', 'SELECT 1;');
      writeSnapshot(previous, [
        { schema: 'game_data', name: 'coaches' },
        { schema: 'game_data', name: 'coaches_history' },
      ]);
      childProcess.execFileSync.mockImplementation(() => {
        const next = addMigration('20260102000000_next', createBlockSql);
        writeSnapshot(next, [
          { schema: 'game_data', name: 'coaches' },
          { schema: 'game_data', name: 'coaches_history' },
        ]);
        return '';
      });

      service.generate(['--name', 'noop'], root);

      expect(
        readFileSync(
          join(migrationsDir, '20260102000000_next', 'migration.sql'),
          'utf-8',
        ),
      ).toBe(createBlockSql);
      expect(console.log).not.toHaveBeenCalled();
    });

    it('writes the exact rewritten sql for several new history tables, including names containing _history', () => {
      const historyTableSql = (table: string): string =>
        `CREATE TABLE "game_data"."${table}_history" (\n\t"id" integer\n);--> statement-breakpoint\n` +
        `ALTER TABLE "game_data"."${table}_history" ADD CONSTRAINT "${table}_history_id_fkey_hash" FOREIGN KEY ("id") REFERENCES "game_data"."${table}"("id");`;
      const tables = ['coaches', 'match_history_notes'];
      childProcess.execFileSync.mockImplementation(() => {
        const first = addMigration(
          '20260101000000_first',
          tables.map(historyTableSql).join('--> statement-breakpoint\n'),
        );
        writeSnapshot(
          first,
          tables.flatMap((name) => [
            { schema: 'game_data', name },
            { schema: 'game_data', name: `${name}_history` },
          ]),
        );
        return '';
      });

      service.generate(['--name', 'add_tables'], root);

      const appended = tables
        .map((table) =>
          [
            service.buildNewHistoryTableConstraintsSql('game_data', table),
            service.buildTriggerSql('game_data', table),
          ].join('\n--> statement-breakpoint\n'),
        )
        .join('\n--> statement-breakpoint\n');
      expect(
        readFileSync(
          join(migrationsDir, '20260101000000_first', 'migration.sql'),
          'utf-8',
        ),
      ).toBe(
        'CREATE TABLE "game_data"."coaches_history" (LIKE "game_data"."coaches");--> statement-breakpoint\n' +
          'CREATE TABLE "game_data"."match_history_notes_history" (LIKE "game_data"."match_history_notes");' +
          `\n--> statement-breakpoint\n${appended}\n`,
      );
      expect(console.log).toHaveBeenCalledWith(
        'Rewrote history-table DDL (LIKE + PK/FK + triggers) for: game_data.coaches_history, game_data.match_history_notes_history',
      );
    });

    it('does nothing when drizzle-kit produces no new migration folder', () => {
      const existing = addMigration('20260101000000_existing', 'SELECT 1;');
      writeSnapshot(existing, [{ schema: 'game_data', name: 'coaches' }]);
      childProcess.execFileSync.mockReturnValue('');

      service.generate(['--name', 'no_changes'], root);

      expect(readFileSync(join(existing, 'migration.sql'), 'utf-8')).toBe(
        'SELECT 1;',
      );
      expect(console.log).not.toHaveBeenCalled();
    });

    it('refuses to run drizzle-kit without a migration name', () => {
      const exit = vi
        .spyOn(process, 'exit')
        .mockImplementation((code?: number | string | null) => {
          throw new Error(`process.exit: ${String(code)}`);
        });

      expect(() => {
        service.generate([], root);
      }).toThrow('process.exit: 1');
      expect(exit).toHaveBeenCalledWith(1);
      expect(childProcess.execFileSync).not.toHaveBeenCalled();
      expect(console.error).toHaveBeenCalledWith(
        'db:generate requires a descriptive migration name.\n' +
          'Pass one with --name, e.g.: pnpm db:generate --name add_players_table',
      );
    });
  });
});

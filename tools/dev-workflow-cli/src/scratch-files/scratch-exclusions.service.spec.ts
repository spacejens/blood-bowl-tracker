import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { ScratchExclusionsService } from './scratch-exclusions.service';

describe('ScratchExclusionsService', () => {
  let service: ScratchExclusionsService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [ScratchExclusionsService],
    }).compile();
    service = moduleRef.get(ScratchExclusionsService);
  });

  it.each([
    'node_modules/',
    'packages/db/node_modules/',
    'tools/dev-workflow-cli/dist/main.js',
    'apps/discord-bot/build/',
    'packages/db/coverage/',
    'coverage',
    'tools/dev-workflow-cli/tsconfig.build.tsbuildinfo',
    'docs/plans',
    'docs/plans/2026-01-01-x-design.md',
    'docs/superpowers/plans/y.md',
    '.superpowers/brainstorm/page.html',
    'tools/import-bbl/data',
    'tools/import-tp/data/',
    'tools/import-manual-planner-cli/data/feed.json',
    'tools/some-future-tool/data/x.json',
    'apps/discord-bot/.env',
    'apps/discord-bot/.env.production',
    '.env.local',
    'tools/import-tp/import-tp-config.json5',
    'tools/import-tp/import-tp-config.production.json5',
    'tools/backup-cli/backup-cli-config.json5',
    '.claude/worktrees/',
    '.claude/worktrees/issue-1-x/notes.md',
    '.claude/review-lock/state.json',
    '.claude/settings.local.json',
    '.vscode/',
    '.vscode/settings.json',
    'tmp/experiment/.vscode/',
  ])('excludes %s', (path) => {
    expect(service.isExcluded(path)).toBe(true);
  });

  it.each([
    'notes.md',
    'tmp/debug.log',
    'tools/review-race/output/',
    'docs/schemaspy-output/',
    'packages/db/reports/mutation/',
    'tools/dev-workflow-cli/.stryker-tmp/',
    'docs/plansfoo.md',
    'tools/import-tp/database.json',
    'tools/data/readme.md',
    '.claude/settings.json.bak',
    'environment.md',
  ])('does not exclude %s', (path) => {
    expect(service.isExcluded(path)).toBe(false);
  });
});

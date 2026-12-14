import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { GitRootsService } from '@blood-bowl-tracker/cli-shared';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mock, MockProxy } from 'vitest-mock-extended';

import { CheckStaleReferencesService } from './check-stale-references.service';
import { KnownReferencesService } from './known-references.service';
import { ReferenceExtractorService } from './reference-extractor.service';

describe('CheckStaleReferencesService', () => {
  let service: CheckStaleReferencesService;
  let gitRoots: MockProxy<GitRootsService>;
  let known: MockProxy<KnownReferencesService>;
  let root: string;

  const write = (relative: string, content: string): void => {
    const path = join(root, relative);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content, 'utf8');
  };

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'check-stale-references-'));
    gitRoots = mock<GitRootsService>();
    gitRoots.resolve.mockResolvedValue({
      mainRoot: '/somewhere/else',
      worktreeRoot: root,
      isWorktree: true,
    });
    known = mock<KnownReferencesService>();
    known.load.mockReturnValue({
      scripts: new Set(['verify']),
      workspaces: new Set(['@blood-bowl-tracker/db']),
    });

    const moduleRef = await Test.createTestingModule({
      providers: [
        CheckStaleReferencesService,
        ReferenceExtractorService,
        { provide: GitRootsService, useValue: gitRoots },
        { provide: KnownReferencesService, useValue: known },
      ],
    }).compile();
    service = moduleRef.get(CheckStaleReferencesService);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('flags missing paths, unknown scripts and unknown workspaces with file and line', async () => {
    write('docs/real.md', '# real\n');
    write(
      'CLAUDE.md',
      [
        'Read `docs/real.md`.',
        'Run `pnpm verify` then `pnpm nonexistent`.',
        'Use `@blood-bowl-tracker/db` and `@blood-bowl-tracker/gone`.',
        'See `docs/missing.md`.',
      ].join('\n'),
    );

    await expect(service.run()).resolves.toEqual({
      findings: [
        {
          file: 'CLAUDE.md',
          line: 2,
          reference: 'nonexistent',
          kind: 'script',
        },
        {
          file: 'CLAUDE.md',
          line: 3,
          reference: '@blood-bowl-tracker/gone',
          kind: 'workspace',
        },
        {
          file: 'CLAUDE.md',
          line: 4,
          reference: 'docs/missing.md',
          kind: 'path',
        },
      ],
    });
  });

  it('scans each skill SKILL.md in name order after CLAUDE.md, skipping folders without one', async () => {
    write('CLAUDE.md', '`docs/claude-missing.md`');
    write('.claude/skills/beta/SKILL.md', '`docs/b-missing.md`');
    write('.claude/skills/alpha/SKILL.md', '`docs/a-missing.md`');
    mkdirSync(join(root, '.claude/skills/gamma'), { recursive: true });

    const { findings } = await service.run();

    expect(findings.map(({ file }) => file)).toEqual([
      'CLAUDE.md',
      '.claude/skills/alpha/SKILL.md',
      '.claude/skills/beta/SKILL.md',
    ]);
  });

  it('checks the checkout it runs in', async () => {
    await service.run();

    expect(known.load).toHaveBeenCalledWith(root);
  });

  it('returns no findings when there is no CLAUDE.md and no skills directory', async () => {
    await expect(service.run()).resolves.toEqual({ findings: [] });
  });
});

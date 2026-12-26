import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { GitRootsService } from '@blood-bowl-tracker/dev-workflow-shared';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { CheckStaleReferencesService } from './check-stale-references.service';
import { KnownReferencesService } from './known-references.service';
import { ReferenceExtractorService } from './reference-extractor.service';

describe('CheckStaleReferencesService', () => {
  let service: CheckStaleReferencesService;
  let gitRoots: MockProxy<GitRootsService>;
  let known: MockProxy<KnownReferencesService>;
  let extractor: MockProxy<ReferenceExtractorService>;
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
    extractor = mock<ReferenceExtractorService>();
    extractor.extract.mockReturnValue([]);
    known = mock<KnownReferencesService>();
    known.load.mockReturnValue({
      scripts: new Set(['verify']),
      workspaces: new Set(['@blood-bowl-tracker/db']),
    });

    const moduleRef = await Test.createTestingModule({
      providers: [
        CheckStaleReferencesService,
        { provide: ReferenceExtractorService, useValue: extractor },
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
    write('CLAUDE.md', 'claude text');
    extractor.extract.mockReturnValue([
      { line: 1, reference: 'docs/real.md', kind: 'path' },
      { line: 2, reference: 'verify', kind: 'script' },
      { line: 2, reference: 'nonexistent', kind: 'script' },
      { line: 3, reference: '@blood-bowl-tracker/db', kind: 'workspace' },
      { line: 3, reference: '@blood-bowl-tracker/gone', kind: 'workspace' },
      { line: 4, reference: 'docs/missing.md', kind: 'path' },
    ]);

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
    write('CLAUDE.md', 'claude text');
    write('.claude/skills/beta/SKILL.md', 'beta text');
    write('.claude/skills/alpha/SKILL.md', 'alpha text');
    mkdirSync(join(root, '.claude/skills/gamma'), { recursive: true });
    extractor.extract.mockImplementation((text) => [
      { line: 1, reference: `docs/${text}-missing.md`, kind: 'path' },
    ]);

    const { findings } = await service.run();

    expect(findings.map(({ file }) => file)).toEqual([
      'CLAUDE.md',
      '.claude/skills/alpha/SKILL.md',
      '.claude/skills/beta/SKILL.md',
    ]);
    expect(extractor.extract.mock.calls.map(([text]) => text)).toEqual([
      'claude text',
      'alpha text',
      'beta text',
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

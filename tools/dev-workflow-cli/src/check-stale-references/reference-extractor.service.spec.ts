import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { ReferenceExtractorService } from './reference-extractor.service';

describe('ReferenceExtractorService', () => {
  let service: ReferenceExtractorService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [ReferenceExtractorService],
    }).compile();
    service = moduleRef.get(ReferenceExtractorService);
  });

  it('finds a backticked repo path with its 1-based line number', () => {
    expect(service.extract('intro\nSee `docs/architecture.md` here')).toEqual([
      { line: 2, reference: 'docs/architecture.md', kind: 'path' },
    ]);
  });

  it('finds paths inside a backticked command', () => {
    expect(
      service.extract('`node tools/dev-workflow-cli/src/main.ts check-drift`'),
    ).toEqual([
      {
        line: 1,
        reference: 'tools/dev-workflow-cli/src/main.ts',
        kind: 'path',
      },
    ]);
  });

  it('reads whole lines inside fenced code blocks and skips the fences', () => {
    const text = [
      '```bash',
      'pnpm verify',
      'node packages/db/src/db.ts',
      '```',
      '~~~',
      'cat .claude/skills/implement/SKILL.md',
      '~~~',
    ].join('\n');

    expect(service.extract(text)).toEqual([
      { line: 2, reference: 'verify', kind: 'script' },
      { line: 3, reference: 'packages/db/src/db.ts', kind: 'path' },
      { line: 6, reference: '.claude/skills/implement/SKILL.md', kind: 'path' },
    ]);
  });

  describe('fence closing', () => {
    it('does not close a tilde fence on a backtick fence line', () => {
      const text = ['~~~', '```', 'cat docs/a.md', '~~~', '`docs/b.md`'].join(
        '\n',
      );

      expect(service.extract(text)).toEqual([
        { line: 3, reference: 'docs/a.md', kind: 'path' },
        { line: 5, reference: 'docs/b.md', kind: 'path' },
      ]);
    });

    it('does not close on a shorter fence', () => {
      const text = ['````', '```', 'cat docs/a.md', '````'].join('\n');

      expect(service.extract(text)).toEqual([
        { line: 3, reference: 'docs/a.md', kind: 'path' },
      ]);
    });

    it('does not close on a fence followed by text', () => {
      const text = ['```', '``` bash', 'cat docs/a.md', '```'].join('\n');

      expect(service.extract(text)).toEqual([
        { line: 3, reference: 'docs/a.md', kind: 'path' },
      ]);
    });

    it('does not open a backtick fence whose info string has a backtick', () => {
      const text = ['```example```', '`docs/missing.md`'].join('\n');

      expect(service.extract(text)).toEqual([
        { line: 2, reference: 'docs/missing.md', kind: 'path' },
      ]);
    });

    it('still opens a tilde fence whose info string has a backtick', () => {
      const text = ['~~~ a`b', 'cat docs/a.md', '~~~'].join('\n');

      expect(service.extract(text)).toEqual([
        { line: 2, reference: 'docs/a.md', kind: 'path' },
      ]);
    });

    it('closes on a longer fence, even with trailing whitespace', () => {
      const text = ['```', 'cat docs/a.md', '````  ', 'prose `docs/b.md`'].join(
        '\n',
      );

      expect(service.extract(text)).toEqual([
        { line: 2, reference: 'docs/a.md', kind: 'path' },
        { line: 4, reference: 'docs/b.md', kind: 'path' },
      ]);
    });
  });

  it('ignores prose outside backticks and fences', () => {
    expect(
      service.extract('Edit packages/db/src/db.ts and run pnpm verify'),
    ).toEqual([]);
  });

  it('strips leading ./, anchors, line suffixes and trailing punctuation', () => {
    expect(
      service.extract(
        '`./docs/a.md#section`, `apps/x/y.ts:12-30` and `tools/z.ts.`',
      ),
    ).toEqual([
      { line: 1, reference: 'docs/a.md', kind: 'path' },
      { line: 1, reference: 'apps/x/y.ts', kind: 'path' },
      { line: 1, reference: 'tools/z.ts', kind: 'path' },
    ]);
  });

  it.each([
    'tools/import-*/data',
    'docs/<name>/index.md',
    'packages/{a,b}/x.ts',
    'docs/.../x.md',
    'docs/plans/x.md',
    'docs/superpowers/specs/x.md',
    'docs/schemaspy-output/index.html',
    'tools/review-match/output/',
    'tools/review-player/output/report.html',
    'tools/review-race/output',
    'tools/review-star-player/output/',
    'tools/dev-workflow-cli/dist/main.js',
    'tools/import-bbl/data/file.json',
    'apps/discord-bot/.env.production',
    'tools/import-bbl/import-bbl-config.json5',
    '.claude/worktrees/foo',
    '.claude/review-lock/state.json',
    '.claude/settings.local.json',
  ])('skips the glob, placeholder, generated or gitignored path %s', (path) => {
    expect(service.extract(`\`${path}\``)).toEqual([]);
  });

  it('ignores tokens without a recognized directory prefix', () => {
    expect(service.extract('`src/main.ts` and `README.md`')).toEqual([]);
  });

  it('finds pnpm scripts with or without run, skipping pnpm built-ins', () => {
    expect(
      service.extract(
        '`pnpm verify`, `pnpm run hygiene:audit`, `pnpm install`, ' +
          '`pnpm exec vitest run`, `pnpm --filter x run build`, `pnpm 12`',
      ),
    ).toEqual([
      { line: 1, reference: 'verify', kind: 'script' },
      { line: 1, reference: 'hygiene:audit', kind: 'script' },
    ]);
  });

  it('does not read pnpm inside another word', () => {
    expect(service.extract('`my-pnpm build`')).toEqual([]);
  });

  it('finds workspace names, ignoring subpaths and placeholders', () => {
    expect(
      service.extract(
        '`@blood-bowl-tracker/db/test-helpers` and `@blood-bowl-tracker/<name>`',
      ),
    ).toEqual([
      { line: 1, reference: '@blood-bowl-tracker/db', kind: 'workspace' },
    ]);
  });

  it('reports a repeated reference once per line, and again on another line', () => {
    expect(service.extract('`docs/a.md` and `docs/a.md`\n`docs/a.md`')).toEqual(
      [
        { line: 1, reference: 'docs/a.md', kind: 'path' },
        { line: 2, reference: 'docs/a.md', kind: 'path' },
      ],
    );
  });
});

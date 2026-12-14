import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { KnownReferencesService } from './known-references.service';

describe('KnownReferencesService', () => {
  let service: KnownReferencesService;
  let root: string;

  const writeJson = (relative: string, value: unknown): void => {
    const path = join(root, relative);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(value), 'utf8');
  };

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'known-references-'));
    const moduleRef = await Test.createTestingModule({
      providers: [KnownReferencesService],
    }).compile();
    service = moduleRef.get(KnownReferencesService);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('reads root scripts and every workspace name under apps, packages and tools', () => {
    writeJson('package.json', {
      name: 'root',
      scripts: { verify: 'x', 'hygiene:audit': 'y' },
    });
    writeJson('apps/a/package.json', { name: '@blood-bowl-tracker/a' });
    writeJson('packages/b/package.json', { name: '@blood-bowl-tracker/b' });
    mkdirSync(join(root, 'tools/no-manifest'), { recursive: true });
    writeFileSync(join(root, 'tools/stray-file.txt'), 'x', 'utf8');
    writeJson('tools/unnamed/package.json', { private: true });

    const known = service.load(root);

    expect([...known.scripts].sort()).toEqual(['hygiene:audit', 'verify']);
    expect([...known.workspaces].sort()).toEqual([
      '@blood-bowl-tracker/a',
      '@blood-bowl-tracker/b',
    ]);
  });

  it('treats a root package.json without scripts as having none', () => {
    writeJson('package.json', { name: 'root' });

    expect(service.load(root).scripts.size).toBe(0);
  });

  it('throws on a package.json of the wrong shape', () => {
    writeJson('package.json', { name: 5 });

    expect(() => service.load(root)).toThrow(
      `${join(root, 'package.json')} is not a readable package.json`,
    );
  });
});

import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ScratchFileSystemService } from './scratch-file-system.service';

describe('ScratchFileSystemService', () => {
  let service: ScratchFileSystemService;
  let fixture: string;

  beforeEach(async () => {
    fixture = mkdtempSync(join(tmpdir(), 'scratch-fs-'));
    const moduleRef = await Test.createTestingModule({
      providers: [ScratchFileSystemService],
    }).compile();
    service = moduleRef.get(ScratchFileSystemService);
  });

  afterEach(() => {
    rmSync(fixture, { recursive: true, force: true });
  });

  it('describes a file with its size', () => {
    writeFileSync(join(fixture, 'a.log'), 'hello');

    expect(service.lstat(join(fixture, 'a.log'))).toEqual({
      isDirectory: false,
      isSymbolicLink: false,
      sizeBytes: 5,
    });
  });

  it('returns undefined when nothing is there', () => {
    expect(service.lstat(join(fixture, 'missing'))).toBeUndefined();
  });

  it('returns undefined when a parent of the path is a file', () => {
    writeFileSync(join(fixture, 'plain.txt'), '');

    expect(service.lstat(join(fixture, 'plain.txt', 'child'))).toBeUndefined();
  });

  it('describes a symlink to a directory as a link, not a directory', () => {
    mkdirSync(join(fixture, 'target'));
    symlinkSync(join(fixture, 'target'), join(fixture, 'link'));

    expect(service.lstat(join(fixture, 'link'))).toMatchObject({
      isDirectory: false,
      isSymbolicLink: true,
    });
  });

  it('lists children sorted by name, a symlinked directory not as a directory', () => {
    mkdirSync(join(fixture, 'dir'));
    mkdirSync(join(fixture, 'sub'));
    writeFileSync(join(fixture, 'dir', 'b.txt'), '');
    mkdirSync(join(fixture, 'dir', 'a-sub'));
    symlinkSync(join(fixture, 'sub'), join(fixture, 'dir', 'c-link'));

    expect(service.readDirectory(join(fixture, 'dir'))).toEqual([
      { name: 'a-sub', isDirectory: true },
      { name: 'b.txt', isDirectory: false },
      { name: 'c-link', isDirectory: false },
    ]);
  });

  it('lists a directory that is gone, or no longer a directory, as empty', () => {
    writeFileSync(join(fixture, 'plain.txt'), '');

    expect(service.readDirectory(join(fixture, 'missing'))).toEqual([]);
    expect(service.readDirectory(join(fixture, 'plain.txt'))).toEqual([]);
  });

  it.skipIf(process.getuid?.() === 0)(
    'lets an unreadable directory fail instead of listing it as empty',
    () => {
      mkdirSync(join(fixture, 'locked'));
      chmodSync(join(fixture, 'locked'), 0o000);

      try {
        expect(() => service.readDirectory(join(fixture, 'locked'))).toThrow(
          /EACCES/v,
        );
      } finally {
        chmodSync(join(fixture, 'locked'), 0o700);
      }
    },
  );

  it.skipIf(process.getuid?.() === 0)(
    'lets an lstat failure other than a missing path throw',
    () => {
      mkdirSync(join(fixture, 'locked'));
      writeFileSync(join(fixture, 'locked', 'a.txt'), '');
      chmodSync(join(fixture, 'locked'), 0o000);

      try {
        expect(() => service.lstat(join(fixture, 'locked', 'a.txt'))).toThrow(
          /EACCES/v,
        );
      } finally {
        chmodSync(join(fixture, 'locked'), 0o700);
      }
    },
  );

  it('removes a file', () => {
    writeFileSync(join(fixture, 'a.log'), 'x');

    service.remove(join(fixture, 'a.log'));

    expect(existsSync(join(fixture, 'a.log'))).toBe(false);
  });

  it('removes a directory with its contents', () => {
    mkdirSync(join(fixture, 'out', 'nested'), { recursive: true });
    writeFileSync(join(fixture, 'out', 'nested', 'r.html'), 'x');

    service.remove(join(fixture, 'out'));

    expect(existsSync(join(fixture, 'out'))).toBe(false);
  });

  it('removes a symlink itself and leaves its target untouched', () => {
    mkdirSync(join(fixture, 'target'));
    writeFileSync(join(fixture, 'target', 'keep.txt'), 'x');
    symlinkSync(join(fixture, 'target'), join(fixture, 'link'));

    service.remove(join(fixture, 'link'));

    expect(existsSync(join(fixture, 'link'))).toBe(false);
    expect(existsSync(join(fixture, 'target', 'keep.txt'))).toBe(true);
  });

  it('throws when asked to remove something that is not there', () => {
    expect(() => {
      service.remove(join(fixture, 'missing'));
    }).toThrow(/nothing to remove/v);
  });
});

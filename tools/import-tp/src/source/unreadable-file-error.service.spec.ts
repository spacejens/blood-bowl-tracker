import { ImportResultService } from '@blood-bowl-tracker/import';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { UnreadableFileErrorService } from './unreadable-file-error.service';

const FILE = {
  era: 'Fourth era',
  competition: 'chaos-cup-8',
  folder: 'fourth-era/chaos-cup-8',
  type: 'rosters',
  filename: 'rosters_9.json',
} as const;

describe('UnreadableFileErrorService', () => {
  let service: UnreadableFileErrorService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      // Pure and constructor-free (CLAUDE.md carve-out): runs for real.
      providers: [UnreadableFileErrorService, ImportResultService],
    }).compile();
    service = moduleRef.get(UnreadableFileErrorService);
  });

  it('names the file, its folder, its type and the failure', () => {
    expect(service.build(FILE, new Error('bad shape'))).toMatchObject({
      item: {
        era: 'Fourth era',
        competition: 'chaos-cup-8',
        filename: 'rosters_9.json',
      },
      message:
        'Could not parse rosters file "rosters_9.json" in ' +
        '"fourth-era/chaos-cup-8": bad shape',
    });
  });

  it('calls a file of no known type unrecognised', () => {
    const file = { ...FILE, type: 'other', filename: 'notes.json' } as const;

    expect(service.build(file, 'plain text failure').message).toBe(
      'Could not parse unrecognised file "notes.json" in ' +
        '"fourth-era/chaos-cup-8": plain text failure',
    );
  });
});

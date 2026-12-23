import {
  TpFileNameService,
  TpFilesReaderService,
} from '@blood-bowl-tracker/read-tp-files';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { RaceReviewConfigService } from '../config/review-race-config.service';
import { stubTpFiles } from './tp-files-fixtures.test-helpers';
import { TpSkillMasterNamesService } from './tp-skill-master-names.service';

/** Files in one competition, listed in the order given; an Error body makes the read fail. */
async function makeService(
  files: Record<string, unknown>,
): Promise<TpSkillMasterNamesService> {
  const tpFiles = mock<TpFilesReaderService>();
  stubTpFiles(tpFiles, {
    eras: Object.entries(files).map(([name, body]) => ({
      era: 'fourth-era',
      competition: 'a-cup',
      name,
      body,
    })),
  });
  const config: MockProxy<RaceReviewConfigService> =
    mock<RaceReviewConfigService>();
  config.getDataDir.mockReturnValue('/data/tp');
  const moduleRef = await Test.createTestingModule({
    providers: [
      TpSkillMasterNamesService,
      TpFileNameService,
      { provide: TpFilesReaderService, useValue: tpFiles },
      { provide: RaceReviewConfigService, useValue: config },
    ],
  }).compile();
  return moduleRef.get(TpSkillMasterNamesService);
}

describe('TpSkillMasterNamesService', () => {
  it('resolves a skill master id embedded in a roster file', async () => {
    const service = await makeService({
      'rosters_1.json': {
        lineUps: [{ skills: [{ skillMaster: { id: 261, name: 'Guard' } }] }],
      },
    });

    expect(await service.masterFor(261)).toEqual({
      name: 'Guard',
      isElite: false,
    });
  });

  it('or-accumulates the elite marker across embeddings of the same id', async () => {
    const service = await makeService({
      'rosters_1.json': {
        lineUps: [
          { skills: [{ skillMaster: { id: 220, name: 'Block' } }] },
          {
            skills: [
              { skillMaster: { id: 220, name: 'Block', isElite: true } },
            ],
          },
        ],
      },
    });

    expect(await service.masterFor(220)).toEqual({
      name: 'Block',
      isElite: true,
    });
  });

  it('or-accumulates the elite marker regardless of embedding order (elite first)', async () => {
    const service = await makeService({
      'rosters_1.json': {
        lineUps: [
          {
            skills: [
              { skillMaster: { id: 220, name: 'Block', isElite: true } },
            ],
          },
          { skills: [{ skillMaster: { id: 220, name: 'Block' } }] },
        ],
      },
    });

    expect(await service.masterFor(220)).toEqual({
      name: 'Block',
      isElite: true,
    });
  });

  it('ignores files that are not roster files', async () => {
    const service = await makeService({
      'match_1.json': {
        lineUps: [{ skills: [{ skillMaster: { id: 261, name: 'Guard' } }] }],
      },
    });

    expect(await service.masterFor(261)).toBeUndefined();
  });

  it('skips a malformed roster file instead of failing the run', async () => {
    const service = await makeService({
      'rosters_1.json': new Error('Failed to parse TP file rosters_1.json'),
    });

    expect(await service.masterFor(261)).toBeUndefined();
  });

  it('returns undefined for an id no roster file explains', async () => {
    const service = await makeService({
      'rosters_1.json': {
        lineUps: [{ skills: [{ skillMaster: { id: 261, name: 'Guard' } }] }],
      },
    });

    expect(await service.masterFor(999)).toBeUndefined();
  });

  it('returns undefined when the TP data directory does not exist', async () => {
    const service = await makeService({});

    expect(await service.masterFor(261)).toBeUndefined();
  });

  it('skips a null skillMaster and a skillMaster with an empty name, still finding the others', async () => {
    const service = await makeService({
      'rosters_1.json': {
        lineUps: [
          { skillMaster: null },
          { skillMaster: { id: 5, name: '' } },
          { skills: [{ skillMaster: { id: 261, name: 'Guard' } }] },
        ],
      },
    });

    expect(await service.masterFor(5)).toBeUndefined();
    expect(await service.masterFor(261)).toEqual({
      name: 'Guard',
      isElite: false,
    });
  });
});

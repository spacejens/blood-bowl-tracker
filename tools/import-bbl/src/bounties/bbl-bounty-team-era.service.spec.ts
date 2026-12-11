import type { UpsertTeam } from '@blood-bowl-tracker/api-contract';
import type { ImportError } from '@blood-bowl-tracker/import';
import { TeamsImportService } from '@blood-bowl-tracker/import';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import type { BblTeamEraContext } from './bbl-bounty-team-era.service';
import { BblBountyTeamEraService } from './bbl-bounty-team-era.service';

const drive: UpsertTeam = {
  name: 'Drive-by Kings',
  raceId: 3,
  coachId: 4,
  eras: [300],
  externalIds: [{ externalSystemId: 1, externalId: 'dri' }],
};

function teamRecord(eras: { id: number; eraId: number }[]) {
  return {
    id: 1,
    name: 'Drive-by Kings',
    raceId: 3,
    coachId: 4,
    eras,
    createdAt: new Date('2026-01-01'),
    created: false,
  };
}

describe('BblBountyTeamEraService', () => {
  let service: BblBountyTeamEraService;
  let teamsImport: MockProxy<TeamsImportService>;
  let context: BblTeamEraContext;

  beforeEach(async () => {
    teamsImport = mock<TeamsImportService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        BblBountyTeamEraService,
        { provide: TeamsImportService, useValue: teamsImport },
      ],
    }).compile();
    service = moduleRef.get(BblBountyTeamEraService);
    context = { teamsByCode: new Map([['dri', drive]]), cache: new Map() };
  });

  it("returns the team's team era in the requested era", async () => {
    teamsImport.upsert.mockResolvedValue(
      teamRecord([
        { id: 501, eraId: 300 },
        { id: 502, eraId: 310 },
      ]),
    );

    await expect(
      service.resolve({ teamCode: 'dri', eraId: 310, context }, []),
    ).resolves.toBe(502);
  });

  it('reads the team eras through an upsert that adds no era', async () => {
    teamsImport.upsert.mockResolvedValue(teamRecord([]));
    const errors: ImportError[] = [];

    await service.resolve({ teamCode: 'dri', eraId: 300, context }, errors);

    expect(teamsImport.upsert).toHaveBeenCalledWith(
      { ...drive, eras: [] },
      errors,
    );
  });

  it('reads each team once per run, whatever era is asked for', async () => {
    teamsImport.upsert.mockResolvedValue(
      teamRecord([
        { id: 501, eraId: 300 },
        { id: 502, eraId: 310 },
      ]),
    );

    await service.resolve({ teamCode: 'dri', eraId: 300, context }, []);
    const second = await service.resolve(
      { teamCode: 'dri', eraId: 310, context },
      [],
    );

    expect(second).toBe(502);
    expect(teamsImport.upsert).toHaveBeenCalledTimes(1);
  });

  it('returns undefined when the team has no team era in the requested era', async () => {
    teamsImport.upsert.mockResolvedValue(teamRecord([{ id: 501, eraId: 300 }]));

    await expect(
      service.resolve({ teamCode: 'dri', eraId: 999, context }, []),
    ).resolves.toBeUndefined();
  });

  it('returns undefined without an upsert when the team code was not imported', async () => {
    await expect(
      service.resolve({ teamCode: 'xyz', eraId: 300, context }, []),
    ).resolves.toBeUndefined();
    expect(teamsImport.upsert).not.toHaveBeenCalled();
  });

  it('returns undefined, and does not retry, when the team upsert fails', async () => {
    teamsImport.upsert.mockResolvedValue(undefined);

    await service.resolve({ teamCode: 'dri', eraId: 300, context }, []);
    const second = await service.resolve(
      { teamCode: 'dri', eraId: 300, context },
      [],
    );

    expect(second).toBeUndefined();
    expect(teamsImport.upsert).toHaveBeenCalledTimes(1);
  });
});

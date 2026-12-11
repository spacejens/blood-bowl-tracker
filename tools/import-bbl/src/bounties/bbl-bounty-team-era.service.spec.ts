import type { Era, UpsertTeam } from '@blood-bowl-tracker/api-contract';
import type { ImportError } from '@blood-bowl-tracker/import';
import { TeamsImportService } from '@blood-bowl-tracker/import';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import { era } from '../shared/curated-era.test-helpers';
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
  let eraById: Map<number, Era>;

  beforeEach(async () => {
    teamsImport = mock<TeamsImportService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        BblBountyTeamEraService,
        { provide: TeamsImportService, useValue: teamsImport },
      ],
    }).compile();
    service = moduleRef.get(BblBountyTeamEraService);
    eraById = new Map(
      [
        era({ id: 300, startDate: '2011-09-09' }),
        era({ id: 310, startDate: '2014-01-01' }),
        era({ id: 320, startDate: '2016-01-01' }),
        era({ id: 330, startDate: '2018-01-01' }),
      ].map((e) => [e.id, e]),
    );
    context = {
      teamsByCode: new Map([['dri', drive]]),
      eraById,
      cache: new Map(),
    };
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
    teamsImport.upsert.mockResolvedValue(teamRecord([{ id: 502, eraId: 310 }]));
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

  it('prefers the team era in the requested era over any nearer one', async () => {
    teamsImport.upsert.mockResolvedValue(
      teamRecord([
        { id: 501, eraId: 300 },
        { id: 502, eraId: 310 },
      ]),
    );
    eraById.set(310, era({ id: 310, startDate: '2011-09-09' }));

    await expect(
      service.resolve({ teamCode: 'dri', eraId: 300, context }, []),
    ).resolves.toBe(501);
  });

  it("falls back to the team's only team era when it has none in the requested era", async () => {
    teamsImport.upsert.mockResolvedValue(teamRecord([{ id: 502, eraId: 310 }]));

    await expect(
      service.resolve({ teamCode: 'dri', eraId: 999, context }, []),
    ).resolves.toBe(502);
  });

  it('falls back to the team era whose era starts nearest the requested era', async () => {
    teamsImport.upsert.mockResolvedValue(
      teamRecord([
        { id: 501, eraId: 300 },
        { id: 503, eraId: 320 },
        { id: 504, eraId: 330 },
      ]),
    );
    eraById.set(310, era({ id: 310, startDate: '2016-06-01' }));

    await expect(
      service.resolve({ teamCode: 'dri', eraId: 310, context }, []),
    ).resolves.toBe(503);
  });

  it('breaks a tie in distance in favour of the earlier era', async () => {
    teamsImport.upsert.mockResolvedValue(
      teamRecord([
        { id: 504, eraId: 330 },
        { id: 501, eraId: 300 },
      ]),
    );
    eraById.set(300, era({ id: 300, startDate: '2017-01-01' }));
    eraById.set(310, era({ id: 310, startDate: '2018-01-01' }));
    eraById.set(330, era({ id: 330, startDate: '2019-01-01' }));

    await expect(
      service.resolve({ teamCode: 'dri', eraId: 310, context }, []),
    ).resolves.toBe(501);
  });

  it('returns undefined among several team eras when the requested era has no known start date', async () => {
    teamsImport.upsert.mockResolvedValue(
      teamRecord([
        { id: 501, eraId: 300 },
        { id: 503, eraId: 320 },
      ]),
    );

    await expect(
      service.resolve({ teamCode: 'dri', eraId: 999, context }, []),
    ).resolves.toBeUndefined();
  });

  it("returns undefined among several team eras when a candidate's era has no usable start date", async () => {
    teamsImport.upsert.mockResolvedValue(
      teamRecord([
        { id: 501, eraId: 300 },
        { id: 503, eraId: 320 },
        { id: 509, eraId: 999 },
      ]),
    );
    eraById.set(320, era({ id: 320, startDate: 'not a date' }));

    await expect(
      service.resolve({ teamCode: 'dri', eraId: 310, context }, []),
    ).resolves.toBeUndefined();
  });

  it('returns undefined when the team has no team era at all', async () => {
    teamsImport.upsert.mockResolvedValue(teamRecord([]));

    await expect(
      service.resolve({ teamCode: 'dri', eraId: 300, context }, []),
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

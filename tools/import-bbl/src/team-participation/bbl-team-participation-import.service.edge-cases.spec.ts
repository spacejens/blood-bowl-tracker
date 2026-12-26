import { describe, expect, it } from 'vitest';

import type { BblUpsertCompetition } from '../competitions/bbl-competitions-import.service';
import {
  competition,
  home,
  makeRaceRecord,
  makeService,
  makeTeamRecord,
  matchTeams,
  racesByRaceId,
  resultArgs,
} from './bbl-team-participation-import.test-helpers';

const playedAt = new Date(Date.UTC(2021, 9, 1));

describe('BblTeamParticipationImportService edge cases', () => {
  it('names the competition and team on the error for a team id it cannot resolve', async () => {
    const { service, mocks } = await makeService({
      matches: { '1': [{ bblId: 'm1', date: playedAt }] },
      matchTeamsByBblId: { m1: matchTeams('m1', 'sew', 'unknown') },
    });
    mocks.teamsImport.upsert.mockResolvedValue(
      makeTeamRecord({ id: 1, eras: [{ id: 1001, eraId: 200 }] }),
    );
    mocks.competitionsImport.upsertCompetition.mockResolvedValue(true);
    mocks.racesImport.upsert.mockResolvedValue(makeRaceRecord(1));

    await service.importTeamParticipation({
      competitionsByBblId: new Map([['1', competition]]),
      teamsByCode: new Map([['sew', home]]),
      racesByRaceId,
    });

    expect(
      resultArgs(mocks.resultSpy).errors.find((e) =>
        e.message.includes('could not resolve team id "unknown"'),
      )?.item,
    ).toEqual({ competition: 'Major Season 1', team: 'unknown' });
  });

  it('names the competition and match on the error when both team eras do not resolve', async () => {
    const { service, mocks } = await makeService({
      matches: { '1': [{ bblId: 'm1', date: playedAt }] },
      matchTeamsByBblId: { m1: matchTeams('m1', 'sew', 'unknown') },
    });
    mocks.teamsImport.upsert.mockResolvedValue(
      makeTeamRecord({ id: 1, eras: [{ id: 1001, eraId: 200 }] }),
    );
    mocks.competitionsImport.upsertCompetition.mockResolvedValue(true);
    mocks.racesImport.upsert.mockResolvedValue(makeRaceRecord(1));

    await service.importTeamParticipation({
      competitionsByBblId: new Map([['1', competition]]),
      teamsByCode: new Map([['sew', home]]),
      racesByRaceId,
    });

    expect(
      resultArgs(mocks.resultSpy).errors.find((e) =>
        e.message.includes('could not resolve both team eras'),
      )?.item,
    ).toEqual({ competition: 'Major Season 1', match: 'm1' });
  });

  it('names the competition on the error when it has no imported competition id', async () => {
    const { service, mocks } = await makeService({
      matches: { '1': [{ bblId: 'm1', date: playedAt }] },
      matchTeamsByBblId: { m1: matchTeams('m1', 'sew', 'sew') },
      competitionIdsByBblId: new Map(),
    });
    mocks.teamsImport.upsert.mockResolvedValue(
      makeTeamRecord({ id: 1, eras: [{ id: 1001, eraId: 200 }] }),
    );
    mocks.competitionsImport.upsertCompetition.mockResolvedValue(true);
    mocks.racesImport.upsert.mockResolvedValue(makeRaceRecord(1));

    await service.importTeamParticipation({
      competitionsByBblId: new Map([['1', competition]]),
      teamsByCode: new Map([['sew', home]]),
      racesByRaceId,
    });

    expect(
      resultArgs(mocks.resultSpy).errors.find((e) =>
        e.message.includes('no imported competition id'),
      )?.item,
    ).toEqual({ competition: 'Major Season 1' });
  });

  it('names the competition and match on the error when a match has no detail entry', async () => {
    const { service, mocks } = await makeService({
      matches: {
        '1': [
          { bblId: 'm1', date: playedAt },
          { bblId: 'm2', date: playedAt },
        ],
      },
      matchTeamsByBblId: { m1: matchTeams('m1', 'sew', 'sew') },
    });
    mocks.teamsImport.upsert.mockResolvedValue(
      makeTeamRecord({ id: 1, eras: [{ id: 1001, eraId: 200 }] }),
    );
    mocks.competitionsImport.upsertCompetition.mockResolvedValue(true);
    mocks.racesImport.upsert.mockResolvedValue(makeRaceRecord(1));

    await service.importTeamParticipation({
      competitionsByBblId: new Map([['1', competition]]),
      teamsByCode: new Map([['sew', home]]),
      racesByRaceId,
    });

    expect(
      resultArgs(mocks.resultSpy).errors.find((e) =>
        e.message.includes('could not find match details for match "m2"'),
      )?.item,
    ).toEqual({ competition: 'Major Season 1', match: 'm2' });
  });

  it('falls back to the competition BBL id in the error when the competition is not in the payload', async () => {
    const { service, mocks } = await makeService({
      matches: { '99': [{ bblId: 'm9', date: playedAt }] },
    });

    await service.importTeamParticipation({
      competitionsByBblId: new Map([['1', competition]]),
      teamsByCode: new Map(),
      racesByRaceId,
    });

    const error = resultArgs(mocks.resultSpy).errors.find((e) =>
      e.message.includes('could not find match details for match "m9"'),
    );
    expect(error?.message).toContain('competition "99"');
    expect(error?.item).toEqual({ competition: '99', match: 'm9' });
  });

  it("takes the team era id from the upserted team's era matching the competition era", async () => {
    const { service, mocks } = await makeService({
      matches: { '1': [{ bblId: 'm1', date: playedAt }] },
      matchTeamsByBblId: { m1: matchTeams('m1', 'sew', 'sew') },
    });
    mocks.teamsImport.upsert.mockResolvedValue(
      makeTeamRecord({
        id: 1,
        eras: [
          { id: 999, eraId: 100 },
          { id: 1001, eraId: 200 },
        ],
      }),
    );
    mocks.competitionsImport.upsertCompetition.mockResolvedValue(true);
    mocks.racesImport.upsert.mockResolvedValue(makeRaceRecord(1));

    const { teamEraIdsByCompetitionBblId } =
      await service.importTeamParticipation({
        competitionsByBblId: new Map([['1', competition]]),
        teamsByCode: new Map([['sew', home]]),
        racesByRaceId,
      });

    expect(mocks.competitionsImport.upsertCompetition).toHaveBeenCalledWith(
      { ...competition, teamEraIds: [1001] },
      expect.any(Array),
    );
    expect(teamEraIdsByCompetitionBblId.get('1')).toEqual(
      new Map([['sew', 1001]]),
    );
  });

  it('reports no team era mapping for a competition whose registered team set is empty', async () => {
    const { service } = await makeService({ standings: { '1': [] } });

    const { teamEraIdsByCompetitionBblId } =
      await service.importTeamParticipation({
        competitionsByBblId: new Map([['1', competition]]),
        teamsByCode: new Map(),
        racesByRaceId,
      });

    expect(teamEraIdsByCompetitionBblId.has('1')).toBe(false);
  });

  it('records one team-era id per era for a team in competitions of two eras', async () => {
    const otherEra: BblUpsertCompetition = {
      ...competition,
      name: 'Major Season 2',
      eraId: 300,
      externalIds: [{ externalSystemId: 1, externalId: '2' }],
    };
    const { service, mocks } = await makeService({
      standings: { '1': ['sew'], '2': ['sew'] },
    });
    mocks.teamsImport.upsert
      .mockResolvedValueOnce(
        makeTeamRecord({ id: 1, eras: [{ id: 1001, eraId: 200 }] }),
      )
      .mockResolvedValueOnce(
        makeTeamRecord({ id: 1, eras: [{ id: 1002, eraId: 300 }] }),
      );
    mocks.competitionsImport.upsertCompetition.mockResolvedValue(true);
    mocks.racesImport.upsert.mockResolvedValue(makeRaceRecord(1));

    await service.importTeamParticipation({
      competitionsByBblId: new Map([
        ['1', competition],
        ['2', otherEra],
      ]),
      teamsByCode: new Map([['sew', home]]),
      racesByRaceId,
    });

    expect(
      mocks.teamsImport.upsert.mock.calls.map(([data]) => data.eraExternalIds),
    ).toEqual([
      [{ externalSystemId: 1, externalId: 'sew-200' }],
      [{ externalSystemId: 1, externalId: 'sew-300' }],
    ]);
    expect(
      mocks.teamsImport.upsert.mock.calls.map(([data]) => data.eras),
    ).toEqual([[200], [300]]);
  });
});

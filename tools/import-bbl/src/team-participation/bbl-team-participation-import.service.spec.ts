import type { UpsertMatch, UpsertTeam } from '@blood-bowl-tracker/api-contract';
import type { BatchBuffer, ImportError } from '@blood-bowl-tracker/import';
import { defined } from '@blood-bowl-tracker/test-support';
import { describe, expect, it } from 'vitest';

import type { BblUpsertCompetition } from '../competitions/bbl-competitions-import.service';
import {
  LOOKUP_TRANSPORT_ERROR,
  mockTransportFailedLookup,
} from '../shared/reference-lookup-mock.test-helpers';
import {
  away,
  competition,
  home,
  makeRaceRecord,
  makeService,
  makeTeamRecord,
  matchTeams,
  noMergeResolution,
  orcRace,
  racesByRaceId,
  resultArgs,
  vampireRace,
} from './bbl-team-participation-import.test-helpers';

describe('BblTeamParticipationImportService', () => {
  it('syncs team eras, competition teams, and race eras from match team ids', async () => {
    const { service, mocks } = await makeService({
      matches: { '1': [{ bblId: 'm1', date: new Date(Date.UTC(2021, 9, 1)) }] },
      matchTeamsByBblId: { m1: matchTeams('m1', 'sew', 'vor') },
    });
    mocks.teamsImport.upsert.mockImplementation((data) =>
      Promise.resolve(
        data.name === 'Sewerton Scavengers'
          ? makeTeamRecord({ id: 1, eras: [{ id: 1001, eraId: 200 }] })
          : makeTeamRecord({ id: 2, eras: [{ id: 1002, eraId: 200 }] }),
      ),
    );
    mocks.competitionsImport.upsertCompetition.mockResolvedValue(true);
    mocks.racesImport.upsert.mockResolvedValue(makeRaceRecord(1));

    const { eraIdsByRaceId } = await service.importTeamParticipation({
      competitionsByBblId: new Map([['1', competition]]),
      teamsByCode: new Map([
        ['sew', home],
        ['vor', away],
      ]),
      racesByRaceId,
    });

    expect(resultArgs(mocks.resultSpy).imported).toBe(1);
    expect(mocks.teamsImport.upsert).toHaveBeenCalledWith(
      {
        ...home,
        eras: [200],
        eraExternalIds: [{ externalSystemId: 1, externalId: 'sew-200' }],
      },
      expect.any(Array),
    );
    expect(mocks.competitionsImport.upsertCompetition).toHaveBeenCalledWith(
      { ...competition, teamEraIds: [1001, 1002] },
      expect.any(Array),
    );
    expect(mocks.racesImport.upsert).toHaveBeenCalledWith(
      { ...orcRace, eras: [200] },
      expect.any(Array),
    );
    expect(mocks.racesImport.upsert).toHaveBeenCalledWith(
      { ...vampireRace, eras: [200] },
      expect.any(Array),
    );
    expect(eraIdsByRaceId).toEqual(
      new Map([
        [5, new Set([200])],
        [7, new Set([200])],
      ]),
    );
  });

  it("reports each competition's team code to team era mapping", async () => {
    const { service, mocks } = await makeService({
      matches: { '1': [{ bblId: 'm1', date: new Date(Date.UTC(2021, 9, 1)) }] },
      matchTeamsByBblId: { m1: matchTeams('m1', 'sew', 'vor') },
    });
    mocks.teamsImport.upsert.mockImplementation((data) =>
      Promise.resolve(
        data.name === 'Sewerton Scavengers'
          ? makeTeamRecord({ id: 1, eras: [{ id: 1001, eraId: 200 }] })
          : makeTeamRecord({ id: 2, eras: [{ id: 1002, eraId: 200 }] }),
      ),
    );
    mocks.competitionsImport.upsertCompetition.mockResolvedValue(true);
    mocks.racesImport.upsert.mockResolvedValue(makeRaceRecord(1));

    const { teamEraIdsByCompetitionBblId } =
      await service.importTeamParticipation({
        competitionsByBblId: new Map([['1', competition]]),
        teamsByCode: new Map([
          ['sew', home],
          ['vor', away],
        ]),
        racesByRaceId,
      });

    expect(teamEraIdsByCompetitionBblId.get('1')?.get('sew')).toBe(1001);
    expect(teamEraIdsByCompetitionBblId.get('1')?.get('vor')).toBe(1002);
  });

  it('re-upserts each race that participated, with the set of eras it appeared in', async () => {
    const otherEraCompetition: BblUpsertCompetition = {
      ...competition,
      name: 'Major Season 2',
      eraId: 999,
      externalIds: [{ externalSystemId: 1, externalId: '2' }],
    };
    const { service, mocks } = await makeService({
      matches: {
        '1': [{ bblId: 'm1', date: new Date(Date.UTC(2021, 9, 1)) }],
        '2': [{ bblId: 'm2', date: new Date(Date.UTC(2022, 9, 1)) }],
      },
      matchTeamsByBblId: {
        m1: matchTeams('m1', 'sew', 'sew'),
        m2: matchTeams('m2', 'sew', 'sew'),
      },
    });
    mocks.teamsImport.upsert.mockImplementation((data) => {
      const eraId = data.eras.at(0) ?? 0;
      return Promise.resolve(
        data.name === 'Sewerton Scavengers'
          ? makeTeamRecord({ id: 1, eras: [{ id: 1001, eraId }] })
          : makeTeamRecord({ id: 2, eras: [{ id: 1002, eraId }] }),
      );
    });
    mocks.competitionsImport.upsertCompetition.mockResolvedValue(true);
    mocks.racesImport.upsert.mockResolvedValue(makeRaceRecord(1));

    await service.importTeamParticipation({
      competitionsByBblId: new Map([
        ['1', competition],
        ['2', otherEraCompetition],
      ]),
      teamsByCode: new Map([['sew', home]]),
      racesByRaceId,
    });

    expect(mocks.racesImport.upsert).toHaveBeenCalledWith(
      { ...orcRace, eras: [200, 999] },
      expect.any(Array),
    );
  });

  it('records an error and skips a team id it cannot resolve', async () => {
    const { service, mocks } = await makeService({
      matches: { '1': [{ bblId: 'm1', date: new Date(Date.UTC(2021, 9, 1)) }] },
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

    const { imported, errors } = resultArgs(mocks.resultSpy);
    expect(imported).toBe(1);
    expect(mocks.teamsImport.upsert).toHaveBeenCalledTimes(1);
    expect(mocks.competitionsImport.upsertCompetition).toHaveBeenCalledWith(
      { ...competition, teamEraIds: [1001] },
      expect.any(Array),
    );
    expect(
      errors.some((e) =>
        e.message.includes('could not resolve team id "unknown"'),
      ),
    ).toBe(true);
  });

  it('records an error and skips a match with no match-detail entry, importing the rest', async () => {
    const { service, mocks } = await makeService({
      matches: {
        '1': [
          { bblId: 'm1', date: new Date(Date.UTC(2021, 9, 1)) },
          { bblId: 'm2', date: new Date(Date.UTC(2021, 9, 2)) },
        ],
      },
      matchTeamsByBblId: {
        m1: matchTeams('m1', 'sew', 'sew'),
        // m2 intentionally absent
      },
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

    const { imported, errors } = resultArgs(mocks.resultSpy);
    expect(imported).toBe(1);
    expect(mocks.competitionsImport.upsertCompetition).toHaveBeenCalledWith(
      { ...competition, teamEraIds: [1001] },
      expect.any(Array),
    );
    expect(
      errors.some((e) =>
        e.message.includes('could not find match details for match "m2"'),
      ),
    ).toBe(true);
  });

  it('skips a competition with no completed match rows', async () => {
    const { service, mocks } = await makeService({});

    await service.importTeamParticipation({
      competitionsByBblId: new Map([['1', competition]]),
      teamsByCode: new Map([['sew', home]]),
      racesByRaceId,
    });

    expect(resultArgs(mocks.resultSpy).imported).toBe(0);
    expect(mocks.teamsImport.upsert).not.toHaveBeenCalled();
    expect(mocks.competitionsImport.upsertCompetition).not.toHaveBeenCalled();
    expect(mocks.racesImport.upsert).not.toHaveBeenCalled();
  });

  it('does not collect a team era id when a team upsert yields no result', async () => {
    const { service, mocks } = await makeService({
      matches: { '1': [{ bblId: 'm1', date: new Date(Date.UTC(2021, 9, 1)) }] },
      matchTeamsByBblId: { m1: matchTeams('m1', 'sew', 'vor') },
    });
    mocks.teamsImport.upsert.mockImplementation((data) =>
      Promise.resolve(
        data.name === 'Sewerton Scavengers'
          ? makeTeamRecord({ id: 1, eras: [{ id: 1001, eraId: 200 }] })
          : undefined,
      ),
    );
    mocks.competitionsImport.upsertCompetition.mockResolvedValue(true);
    mocks.racesImport.upsert.mockResolvedValue(makeRaceRecord(1));

    await service.importTeamParticipation({
      competitionsByBblId: new Map([['1', competition]]),
      teamsByCode: new Map([
        ['sew', home],
        ['vor', away],
      ]),
      racesByRaceId,
    });

    expect(resultArgs(mocks.resultSpy).imported).toBe(1);
    expect(mocks.competitionsImport.upsertCompetition).toHaveBeenCalledWith(
      { ...competition, teamEraIds: [1001] },
      expect.any(Array),
    );
  });

  it('does not re-upsert a race that is missing from the payload map', async () => {
    const { service, mocks } = await makeService({
      matches: { '1': [{ bblId: 'm1', date: new Date(Date.UTC(2021, 9, 1)) }] },
      matchTeamsByBblId: { m1: matchTeams('m1', 'sew', 'sew') },
    });
    mocks.teamsImport.upsert.mockResolvedValue(
      makeTeamRecord({ id: 1, eras: [{ id: 1001, eraId: 200 }] }),
    );
    mocks.competitionsImport.upsertCompetition.mockResolvedValue(true);

    await service.importTeamParticipation({
      competitionsByBblId: new Map([['1', competition]]),
      teamsByCode: new Map([['sew', home]]),
      racesByRaceId: new Map(),
    });

    expect(resultArgs(mocks.resultSpy).imported).toBe(1);
    expect(mocks.racesImport.upsert).not.toHaveBeenCalled();
  });

  it('does not upsert a competition when none of its match team ids resolve', async () => {
    const { service, mocks } = await makeService({
      matches: { '1': [{ bblId: 'm1', date: new Date(Date.UTC(2021, 9, 1)) }] },
      matchTeamsByBblId: { m1: matchTeams('m1', 'unknown', 'unknown') },
    });

    await service.importTeamParticipation({
      competitionsByBblId: new Map([['1', competition]]),
      teamsByCode: new Map([['sew', home]]),
      racesByRaceId,
    });

    expect(resultArgs(mocks.resultSpy).imported).toBe(0);
    expect(mocks.competitionsImport.upsertCompetition).not.toHaveBeenCalled();
  });

  it('does not count a competition as imported when its upsert reports failure', async () => {
    const { service, mocks } = await makeService({
      matches: { '1': [{ bblId: 'm1', date: new Date(Date.UTC(2021, 9, 1)) }] },
      matchTeamsByBblId: { m1: matchTeams('m1', 'sew', 'sew') },
    });
    mocks.teamsImport.upsert.mockResolvedValue(
      makeTeamRecord({ id: 1, eras: [{ id: 1001, eraId: 200 }] }),
    );
    mocks.competitionsImport.upsertCompetition.mockResolvedValue(false);
    mocks.racesImport.upsert.mockResolvedValue(makeRaceRecord(1));

    await service.importTeamParticipation({
      competitionsByBblId: new Map([['1', competition]]),
      teamsByCode: new Map([['sew', home]]),
      racesByRaceId,
    });

    expect(resultArgs(mocks.resultSpy).imported).toBe(0);
    expect(mocks.competitionsImport.upsertCompetition).toHaveBeenCalledTimes(1);
  });

  it('keeps importing the other competitions when one enrollment is rejected', async () => {
    const rejection: ImportError = {
      item: { competition: '1' },
      message:
        'Failed to import competition "Major Season 1": Cannot enroll team era 1002 (team "Vorgash New Order") in competition "Major Season 1": coach "Bob" already has team era 1001 (team "Sewerton Scavengers") in it',
    };
    const cup: BblUpsertCompetition = {
      ...competition,
      name: 'Chaos Cup 1',
      type: 'cup',
      externalIds: [{ externalSystemId: 1, externalId: '2' }],
    };
    const { service, mocks } = await makeService({
      matches: {
        '1': [{ bblId: 'm1', date: new Date(Date.UTC(2021, 9, 1)) }],
        '2': [{ bblId: 'm2', date: new Date(Date.UTC(2021, 10, 1)) }],
      },
      matchTeamsByBblId: {
        m1: matchTeams('m1', 'sew', 'sew'),
        m2: matchTeams('m2', 'sew', 'sew'),
      },
      competitionIdsByBblId: new Map([
        ['1', 42],
        ['2', 43],
      ]),
    });
    mocks.teamsImport.upsert.mockResolvedValue(
      makeTeamRecord({ id: 1, eras: [{ id: 1001, eraId: 200 }] }),
    );
    mocks.competitionsImport.upsertCompetition
      .mockImplementationOnce((_data, errors) => {
        errors.push(rejection);
        return Promise.resolve(false);
      })
      .mockResolvedValueOnce(true);
    mocks.racesImport.upsert.mockResolvedValue(makeRaceRecord(1));

    await service.importTeamParticipation({
      competitionsByBblId: new Map([
        ['1', competition],
        ['2', cup],
      ]),
      teamsByCode: new Map([['sew', home]]),
      racesByRaceId,
    });

    expect(mocks.competitionsImport.upsertCompetition).toHaveBeenCalledTimes(2);
    expect(resultArgs(mocks.resultSpy).imported).toBe(1);
    expect(resultArgs(mocks.resultSpy).errors).toContainEqual(rejection);
  });

  it('upserts match teams with both resolved team eras', async () => {
    const { service, mocks } = await makeService({
      matches: { '1': [{ bblId: 'm1', date: new Date(Date.UTC(2021, 9, 1)) }] },
      matchTeamsByBblId: { m1: matchTeams('m1', 'sew', 'vor') },
    });
    mocks.teamsImport.upsert.mockImplementation((data) =>
      Promise.resolve(
        data.name === 'Sewerton Scavengers'
          ? makeTeamRecord({ id: 1, eras: [{ id: 1001, eraId: 200 }] })
          : makeTeamRecord({ id: 2, eras: [{ id: 1002, eraId: 200 }] }),
      ),
    );
    mocks.competitionsImport.upsertCompetition.mockResolvedValue(true);
    mocks.racesImport.upsert.mockResolvedValue(makeRaceRecord(1));

    await service.importTeamParticipation({
      competitionsByBblId: new Map([['1', competition]]),
      teamsByCode: new Map([
        ['sew', home],
        ['vor', away],
      ]),
      racesByRaceId,
    });

    expect(mocks.matchesImport.addToBatch).toHaveBeenCalledWith(
      expect.anything(),
      {
        competitionId: 42,
        playedAt: new Date(Date.UTC(2021, 9, 1)),
        name: 'Match',
        externalIds: [{ externalSystemId: 1, externalId: 'm1' }],
        teamEraIds: [1001, 1002],
      },
    );
  });

  it('buffers each match-teams re-upsert and flushes once at the end', async () => {
    const { service, mocks } = await makeService({
      matches: { '1': [{ bblId: 'm1', date: new Date(Date.UTC(2021, 9, 1)) }] },
      matchTeamsByBblId: { m1: matchTeams('m1', 'sew', 'vor') },
    });
    mocks.teamsImport.upsert.mockImplementation((data) =>
      Promise.resolve(
        data.name === 'Sewerton Scavengers'
          ? makeTeamRecord({ id: 1, eras: [{ id: 1001, eraId: 200 }] })
          : makeTeamRecord({ id: 2, eras: [{ id: 1002, eraId: 200 }] }),
      ),
    );
    mocks.competitionsImport.upsertCompetition.mockResolvedValue(true);
    mocks.racesImport.upsert.mockResolvedValue(makeRaceRecord(1));

    const batch = { pending: [] } as unknown as BatchBuffer<UpsertMatch>;
    const captured: UpsertMatch[] = [];
    mocks.matchesImport.createBatch.mockReturnValue(batch);
    mocks.matchesImport.addToBatch.mockImplementation((_batch, data) => {
      captured.push(data);
      return Promise.resolve(0);
    });
    mocks.matchesImport.flushBatch.mockResolvedValue(0);

    await service.importTeamParticipation({
      competitionsByBblId: new Map([['1', competition]]),
      teamsByCode: new Map([
        ['sew', home],
        ['vor', away],
      ]),
      racesByRaceId,
    });

    expect(mocks.matchesImport.createBatch).toHaveBeenCalledTimes(1);
    expect(mocks.matchesImport.upsertMatch).not.toHaveBeenCalled();
    expect(captured).toEqual([
      expect.objectContaining({
        teamEraIds: [1001, 1002],
      }),
    ]);
    expect(mocks.matchesImport.flushBatch).toHaveBeenCalledWith(batch);
  });

  it('records an error and skips match teams when a team era does not resolve', async () => {
    const { service, mocks } = await makeService({
      matches: { '1': [{ bblId: 'm1', date: new Date(Date.UTC(2021, 9, 1)) }] },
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

    expect(mocks.matchesImport.addToBatch).not.toHaveBeenCalled();
    expect(
      resultArgs(mocks.resultSpy).errors.some((e) =>
        e.message.includes('could not resolve both team eras'),
      ),
    ).toBe(true);
  });

  it('records an error and skips match teams for a competition with no imported id', async () => {
    const { service, mocks } = await makeService({
      matches: { '1': [{ bblId: 'm1', date: new Date(Date.UTC(2021, 9, 1)) }] },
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

    expect(mocks.matchesImport.addToBatch).not.toHaveBeenCalled();
    expect(
      resultArgs(mocks.resultSpy).errors.some((e) =>
        e.message.includes('no imported competition id'),
      ),
    ).toBe(true);
  });

  it('records the competition lookup transport failure and tags the skip transport', async () => {
    const { service, mocks } = await makeService({
      matches: { '1': [{ bblId: 'm1', date: new Date(Date.UTC(2021, 9, 1)) }] },
      matchTeamsByBblId: { m1: matchTeams('m1', 'sew', 'sew') },
      competitionIdsByBblId: new Map(),
    });
    mockTransportFailedLookup(mocks.lookup, ['competition']);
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

    const { errors } = resultArgs(mocks.resultSpy);
    expect(errors).toContain(LOOKUP_TRANSPORT_ERROR);
    expect(
      errors.find((e) => e.message.includes('no imported competition id'))
        ?.kind,
    ).toBe('transport');
  });

  it('uses the canonical playedAt for both members of a merged pair and unions their teams', async () => {
    // Two source matches in competition '1', four distinct teams.
    const matchA = { bblId: '1061', date: new Date(Date.UTC(2016, 8, 25)) };
    const matchB = { bblId: '1062', date: new Date(Date.UTC(2016, 8, 24)) };

    const teamA1: UpsertTeam = {
      name: 'A1',
      raceId: 1,
      coachId: 1,
      eras: [],
      externalIds: [{ externalSystemId: 1, externalId: 'a1' }],
    };
    const teamA2: UpsertTeam = {
      name: 'A2',
      raceId: 2,
      coachId: 1,
      eras: [],
      externalIds: [{ externalSystemId: 1, externalId: 'a2' }],
    };
    const teamB1: UpsertTeam = {
      name: 'B1',
      raceId: 3,
      coachId: 1,
      eras: [],
      externalIds: [{ externalSystemId: 1, externalId: 'b1' }],
    };
    const teamB2: UpsertTeam = {
      name: 'B2',
      raceId: 4,
      coachId: 1,
      eras: [],
      externalIds: [{ externalSystemId: 1, externalId: 'b2' }],
    };

    const { service, mocks } = await makeService({
      matches: { '1': [matchA, matchB] },
      matchTeamsByBblId: {
        '1061': {
          bblId: '1061',
          homeTeamId: 'a1',
          awayTeamId: 'a2',
          name: 'Match',
        },
        '1062': {
          bblId: '1062',
          homeTeamId: 'b1',
          awayTeamId: 'b2',
          name: 'Match',
        },
      },
    });
    const eraIdByCode: Record<string, number> = {
      a1: 11,
      a2: 12,
      b1: 13,
      b2: 14,
    };
    mocks.teamsImport.upsert.mockImplementation((data) =>
      Promise.resolve(
        makeTeamRecord({
          id: 0,
          eras: [
            {
              id: defined(eraIdByCode[defined(data.externalIds[0]).externalId]),
              eraId: data.eras.at(0) ?? 0,
            },
          ],
        }),
      ),
    );
    mocks.competitionsImport.upsertCompetition.mockResolvedValue(true);
    mocks.racesImport.upsert.mockResolvedValue(makeRaceRecord(1));
    // Both pair members resolve to the earliest of the pair's two dates.
    mocks.matchMerge.resolve.mockResolvedValue({
      ...noMergeResolution(),
      effectivePlayedAt: (bblId, rawDate) =>
        bblId === '1061' || bblId === '1062' ? matchB.date : rawDate,
    });

    await service.importTeamParticipation({
      competitionsByBblId: new Map([['1', competition]]),
      teamsByCode: new Map([
        ['a1', teamA1],
        ['a2', teamA2],
        ['b1', teamB1],
        ['b2', teamB2],
      ]),
      racesByRaceId,
    });

    const matchCalls = mocks.matchesImport.addToBatch.mock.calls.map(
      (c) => c[1] as { playedAt: Date; teamEraIds: number[] },
    );
    expect(matchCalls).toHaveLength(2);
    // Both members use the earliest of the pair's dates (2016-09-24).
    for (const call of matchCalls) {
      expect(call.playedAt).toEqual(new Date(Date.UTC(2016, 8, 24)));
    }
    // Union of both calls' teamEraIds covers all four teams.
    const allTeamEraIds = new Set(matchCalls.flatMap((c) => c.teamEraIds));
    expect(allTeamEraIds).toEqual(new Set([11, 12, 13, 14]));
  });

  it('links a team present only in the standings roster (zero matches)', async () => {
    // No matches at all for competition '1'; the roster is the only source.
    const { service, mocks } = await makeService({
      standings: { '1': ['sew'] },
    });
    mocks.teamsImport.upsert.mockResolvedValue(
      makeTeamRecord({ id: 3, eras: [{ id: 1003, eraId: 200 }] }),
    );
    mocks.competitionsImport.upsertCompetition.mockResolvedValue(true);
    mocks.racesImport.upsert.mockResolvedValue(makeRaceRecord(1));

    await service.importTeamParticipation({
      competitionsByBblId: new Map([['1', competition]]),
      teamsByCode: new Map([['sew', home]]),
      racesByRaceId,
    });

    expect(resultArgs(mocks.resultSpy).imported).toBe(1);
    expect(mocks.teamsImport.upsert).toHaveBeenCalledWith(
      {
        ...home,
        eras: [200],
        eraExternalIds: [{ externalSystemId: 1, externalId: 'sew-200' }],
      },
      expect.any(Array),
    );
    expect(mocks.competitionsImport.upsertCompetition).toHaveBeenCalledWith(
      { ...competition, teamEraIds: [1003] },
      expect.any(Array),
    );
  });

  it('does not double-process a team present in both matches and the roster', async () => {
    const { service, mocks } = await makeService({
      matches: { '1': [{ bblId: 'm1', date: new Date(Date.UTC(2021, 9, 1)) }] },
      matchTeamsByBblId: { m1: matchTeams('m1', 'sew', 'sew') },
      standings: { '1': ['sew'] },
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

    expect(resultArgs(mocks.resultSpy).imported).toBe(1);
    // Set union dedupes 'sew': the team is upserted exactly once.
    expect(mocks.teamsImport.upsert).toHaveBeenCalledTimes(1);
    expect(mocks.competitionsImport.upsertCompetition).toHaveBeenCalledWith(
      { ...competition, teamEraIds: [1001] },
      expect.any(Array),
    );
  });

  it('records an error and skips a roster team code it cannot resolve', async () => {
    const { service, mocks } = await makeService({
      standings: { '1': ['ghost'] },
    });

    await service.importTeamParticipation({
      competitionsByBblId: new Map([['1', competition]]),
      teamsByCode: new Map([['sew', home]]),
      racesByRaceId,
    });

    const { imported, errors } = resultArgs(mocks.resultSpy);
    expect(imported).toBe(0);
    expect(mocks.teamsImport.upsert).not.toHaveBeenCalled();
    expect(
      errors.some((e) =>
        e.message.includes('could not resolve team id "ghost"'),
      ),
    ).toBe(true);
  });

  it('does not redundantly re-sync a competition with zero matches and zero registered teams (its row, with empty teamEraIds, was already created by BblCompetitionsImportService)', async () => {
    const { service, mocks } = await makeService({ standings: {} });

    await service.importTeamParticipation({
      competitionsByBblId: new Map([['1', competition]]),
      teamsByCode: new Map([['sew', home]]),
      racesByRaceId,
    });

    expect(resultArgs(mocks.resultSpy).imported).toBe(0);
    expect(mocks.competitionsImport.upsertCompetition).not.toHaveBeenCalled();
  });

  it('returns the ImportResult built by ImportResultService unchanged', async () => {
    const { service, mocks } = await makeService({
      matches: { '1': [{ bblId: 'm1', date: new Date(Date.UTC(2021, 9, 1)) }] },
      matchTeamsByBblId: { m1: matchTeams('m1', 'sew', 'vor') },
    });

    const { result } = await service.importTeamParticipation({
      competitionsByBblId: new Map([['1', competition]]),
      teamsByCode: new Map([
        ['sew', home],
        ['vor', away],
      ]),
      racesByRaceId,
    });

    expect(result).toBe(defined(mocks.resultSpy.mock.results[0]).value);
  });
});

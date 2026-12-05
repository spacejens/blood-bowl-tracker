import { MatchesService } from '@blood-bowl-tracker/game-data';
import { TpIdShapeService } from '@blood-bowl-tracker/parse-tp';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import {
  AWAY_TEAM_ERA_ID,
  COMPETITION_ID,
  HOME_TEAM_ERA_ID,
  MATCH_TP_ID,
  matchContext,
  TP_SYSTEM_ID,
  tpMatch,
} from './tp-match.test-helpers';
import { TpMatchIdentityService } from './tp-match-identity.service';

const UUID = '400a295c-6de6-4f14-bea8-422dfd85cf4e';
const TEAM_ERA_IDS = [HOME_TEAM_ERA_ID, AWAY_TEAM_ERA_ID];

describe('TpMatchIdentityService', () => {
  let service: TpMatchIdentityService;
  let matches: MockProxy<MatchesService>;

  beforeEach(async () => {
    matches = mock<MatchesService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpMatchIdentityService,
        { provide: MatchesService, useValue: matches },
        // Pure and dependency-free (CLAUDE.md carve-out).
        TpIdShapeService,
      ],
    }).compile();
    service = moduleRef.get(TpMatchIdentityService);
  });

  const own = { externalSystemId: TP_SYSTEM_ID, externalId: UUID };
  const predecessor = { externalSystemId: TP_SYSTEM_ID, externalId: '566088' };

  it('keys an old-format match by its own id, without a lookup', async () => {
    await expect(
      service.externalIds({ match: tpMatch(), context: matchContext() }),
    ).resolves.toEqual([
      { externalSystemId: TP_SYSTEM_ID, externalId: MATCH_TP_ID },
    ]);
    expect(matches.findByFixture).not.toHaveBeenCalled();
  });

  it('adds the UUID to the one stored numeric match of the same fixture', async () => {
    matches.findByFixture.mockResolvedValue([
      { matchId: 7, externalIds: ['566088'], teamEraIds: TEAM_ERA_IDS },
    ]);

    await expect(
      service.externalIds({
        match: tpMatch({ id: UUID, name: 'Round 3' }),
        context: matchContext(),
      }),
    ).resolves.toEqual([predecessor, own]);
    expect(matches.findByFixture).toHaveBeenCalledWith({
      competitionId: COMPETITION_ID,
      name: 'Round 3',
      teamEraIds: TEAM_ERA_IDS,
      externalSystemId: TP_SYSTEM_ID,
    });
  });

  it('finds the stored match whichever team is home', async () => {
    matches.findByFixture.mockResolvedValue([
      { matchId: 7, externalIds: ['566088'], teamEraIds: TEAM_ERA_IDS },
    ]);

    await expect(
      service.externalIds({
        match: tpMatch({ id: UUID }),
        context: matchContext({
          homeTeamEraId: AWAY_TEAM_ERA_ID,
          awayTeamEraId: HOME_TEAM_ERA_ID,
        }),
      }),
    ).resolves.toEqual([predecessor, own]);
  });

  it('reuses a match already stored under this UUID', async () => {
    matches.findByFixture.mockResolvedValue([
      { matchId: 7, externalIds: ['566088', UUID], teamEraIds: TEAM_ERA_IDS },
    ]);

    await expect(
      service.externalIds({
        match: tpMatch({ id: UUID }),
        context: matchContext(),
      }),
    ).resolves.toEqual([predecessor, own]);
  });

  it('keys the match by its UUID alone when the fixture has no stored match', async () => {
    matches.findByFixture.mockResolvedValue([]);

    await expect(
      service.externalIds({
        match: tpMatch({ id: UUID }),
        context: matchContext(),
      }),
    ).resolves.toEqual([own]);
  });

  it('never merges into a match that already has a different UUID', async () => {
    matches.findByFixture.mockResolvedValue([
      {
        matchId: 7,
        externalIds: ['11106fa7-2679-4ed5-9846-8f8c0902c86e'],
        teamEraIds: TEAM_ERA_IDS,
      },
    ]);

    await expect(
      service.externalIds({
        match: tpMatch({ id: UUID }),
        context: matchContext(),
      }),
    ).resolves.toEqual([own]);
  });

  it('never merges into a stored match with more teams than these two', async () => {
    matches.findByFixture.mockResolvedValue([
      {
        matchId: 7,
        externalIds: ['566088'],
        teamEraIds: [...TEAM_ERA_IDS, 33],
      },
    ]);

    await expect(
      service.externalIds({
        match: tpMatch({ id: UUID }),
        context: matchContext(),
      }),
    ).resolves.toEqual([own]);
  });

  it('does not guess between several stored matches of the fixture', async () => {
    matches.findByFixture.mockResolvedValue([
      { matchId: 7, externalIds: ['566088'], teamEraIds: TEAM_ERA_IDS },
      { matchId: 8, externalIds: ['566089'], teamEraIds: TEAM_ERA_IDS },
    ]);

    await expect(
      service.externalIds({
        match: tpMatch({ id: UUID }),
        context: matchContext(),
      }),
    ).resolves.toEqual([own]);
  });
});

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
import {
  PLAYED_AT_TOLERANCE_MS,
  TpMatchIdentityService,
} from './tp-match-identity.service';

const UUID = '400a295c-6de6-4f14-bea8-422dfd85cf4e';
const TEAM_ERA_IDS = [HOME_TEAM_ERA_ID, AWAY_TEAM_ERA_ID];
/** The played time of `tpMatch()`, shared by the stored candidates. */
const PLAYED = new Date('2026-06-13T14:23:37Z');
const HOUR_MS = 60 * 60 * 1000;

describe('TpMatchIdentityService', () => {
  let service: TpMatchIdentityService;
  let matches: MockProxy<MatchesService>;

  beforeEach(async () => {
    matches = mock<MatchesService>();
    matches.resolve.mockResolvedValue({ found: false });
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
    expect(matches.resolve).not.toHaveBeenCalled();
    expect(matches.findByFixture).not.toHaveBeenCalled();
  });

  it('adds the UUID to the one stored numeric match of the same fixture', async () => {
    matches.findByFixture.mockResolvedValue([
      {
        matchId: 7,
        playedAt: PLAYED,
        externalIds: ['566088'],
        teamEraIds: TEAM_ERA_IDS,
      },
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
      {
        matchId: 7,
        playedAt: PLAYED,
        externalIds: ['566088'],
        teamEraIds: TEAM_ERA_IDS,
      },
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

  it('reuses a match already stored under this UUID by that UUID alone, without a fixture lookup', async () => {
    matches.resolve.mockResolvedValue({ found: true, id: 7 });
    matches.findByFixture.mockResolvedValue([
      {
        matchId: 8,
        playedAt: PLAYED,
        externalIds: ['566088'],
        teamEraIds: TEAM_ERA_IDS,
      },
    ]);

    await expect(
      service.externalIds({
        match: tpMatch({ id: UUID }),
        context: matchContext(),
      }),
    ).resolves.toEqual([own]);
    expect(matches.resolve).toHaveBeenCalledWith(own);
    expect(matches.findByFixture).not.toHaveBeenCalled();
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
        playedAt: PLAYED,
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
        playedAt: PLAYED,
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
      {
        matchId: 7,
        playedAt: PLAYED,
        externalIds: ['566088'],
        teamEraIds: TEAM_ERA_IDS,
      },
      {
        matchId: 8,
        playedAt: PLAYED,
        externalIds: ['566089'],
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
  it('merges a stored match played within the tolerance, such as a date alone', async () => {
    matches.findByFixture.mockResolvedValue([
      {
        matchId: 7,
        playedAt: new Date('2026-06-13T00:00:00Z'),
        externalIds: ['566088'],
        teamEraIds: TEAM_ERA_IDS,
      },
    ]);

    await expect(
      service.externalIds({
        match: tpMatch({ id: UUID }),
        context: matchContext(),
      }),
    ).resolves.toEqual([predecessor, own]);
  });

  it('merges a stored match played exactly the tolerance apart', async () => {
    matches.findByFixture.mockResolvedValue([
      {
        matchId: 7,
        playedAt: new Date(PLAYED.getTime() + PLAYED_AT_TOLERANCE_MS),
        externalIds: ['566088'],
        teamEraIds: TEAM_ERA_IDS,
      },
    ]);

    await expect(
      service.externalIds({
        match: tpMatch({ id: UUID }),
        context: matchContext(),
      }),
    ).resolves.toEqual([predecessor, own]);
  });

  it('never merges into a stored match played more than the tolerance apart', async () => {
    matches.findByFixture.mockResolvedValue([
      {
        matchId: 7,
        playedAt: new Date(PLAYED.getTime() - PLAYED_AT_TOLERANCE_MS - HOUR_MS),
        externalIds: ['566088'],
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

  it('keeps the same pairing in another phase, weeks earlier under the same round name, separate', async () => {
    matches.findByFixture.mockResolvedValue([
      {
        matchId: 7,
        playedAt: new Date('2026-05-16T14:00:00Z'),
        externalIds: ['566088'],
        teamEraIds: TEAM_ERA_IDS,
      },
    ]);

    await expect(
      service.externalIds({
        match: tpMatch({ id: UUID, name: 'Round 3' }),
        context: matchContext(),
      }),
    ).resolves.toEqual([own]);
  });

  it('picks the stored match of this phase when another phase repeats the fixture', async () => {
    matches.findByFixture.mockResolvedValue([
      {
        matchId: 7,
        playedAt: new Date('2026-05-16T14:00:00Z'),
        externalIds: ['566001'],
        teamEraIds: TEAM_ERA_IDS,
      },
      {
        matchId: 8,
        playedAt: PLAYED,
        externalIds: ['566088'],
        teamEraIds: TEAM_ERA_IDS,
      },
    ]);

    await expect(
      service.externalIds({
        match: tpMatch({ id: UUID, name: 'Round 3' }),
        context: matchContext(),
      }),
    ).resolves.toEqual([predecessor, own]);
  });

  it('never merges into a stored match when either date is unusable', async () => {
    matches.findByFixture.mockResolvedValue([
      {
        matchId: 7,
        playedAt: new Date(Number.NaN),
        externalIds: ['566088'],
        teamEraIds: TEAM_ERA_IDS,
      },
    ]);

    await expect(
      service.externalIds({
        match: tpMatch({ id: UUID }),
        context: matchContext(),
      }),
    ).resolves.toEqual([own]);
    await expect(
      service.externalIds({
        match: tpMatch({ id: UUID, playedDate: new Date(Number.NaN) }),
        context: matchContext(),
      }),
    ).resolves.toEqual([own]);
  });

  it('never merges into a stored match with no TP id', async () => {
    matches.findByFixture.mockResolvedValue([
      {
        matchId: 7,
        playedAt: PLAYED,
        externalIds: [],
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

  it('never merges into a stored match holding a TP id that is neither numeric nor a UUID', async () => {
    matches.findByFixture.mockResolvedValue([
      {
        matchId: 7,
        playedAt: PLAYED,
        externalIds: ['566088', 'not-an-id'],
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
});

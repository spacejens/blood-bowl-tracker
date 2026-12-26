import type { MatchWithTeamEras } from '@blood-bowl-tracker/game-data';
import { MatchesService } from '@blood-bowl-tracker/game-data';
import {
  ImportResultService,
  UpsertRecorderService,
} from '@blood-bowl-tracker/import-shared';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import {
  bracketMatch,
  COMPETITION_ID,
  COMPETITION_TP_ID,
  MATCH_DB_ID,
  matchContext,
  plannedMatch,
  TP_SYSTEM_ID,
} from './tp-match.test-helpers';
import { TpMatchContextService } from './tp-match-context.service';
import { TpMatchUpsertService } from './tp-match-upsert.service';
import type { TpPlannedMatch } from './tp-planned-match-upsert.service';
import { TpPlannedMatchUpsertService } from './tp-planned-match-upsert.service';

const nothing = { success: true, imported: 0, errors: [] };
const one = { success: true, imported: 1, errors: [] };

describe('TpPlannedMatchUpsertService', () => {
  let service: TpPlannedMatchUpsertService;
  let context: MockProxy<TpMatchContextService>;
  let matchUpsert: MockProxy<TpMatchUpsertService>;
  let matches: MockProxy<MatchesService>;

  beforeEach(async () => {
    context = mock<TpMatchContextService>();
    context.resolve.mockResolvedValue(matchContext());
    matchUpsert = mock<TpMatchUpsertService>();
    matchUpsert.classifyMatch.mockReturnValue('normal');
    matchUpsert.syncPlannedParticipation.mockResolvedValue(true);
    matches = mock<MatchesService>();
    matches.upsert.mockResolvedValue({
      match: mock<MatchWithTeamEras>({ id: MATCH_DB_ID }),
      created: true,
    });
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpPlannedMatchUpsertService,
        ImportResultService,
        UpsertRecorderService,
        { provide: TpMatchContextService, useValue: context },
        { provide: TpMatchUpsertService, useValue: matchUpsert },
        { provide: MatchesService, useValue: matches },
      ],
    }).compile();
    service = moduleRef.get(TpPlannedMatchUpsertService);
  });

  const bracket = [bracketMatch({ id: '662797', winner: undefined })];
  const write = (match: TpPlannedMatch = plannedMatch()) =>
    service.importPlannedMatch({
      match,
      bracket,
      playoffPlaces: 6,
      stagesUncertain: true,
      competitionTpId: COMPETITION_TP_ID,
    });

  it('stores a scheduled match as not yet played and links both teams', async () => {
    await expect(write()).resolves.toEqual({ match: one, participation: one });
    expect(context.resolve).toHaveBeenCalledWith({
      match: plannedMatch(),
      competitionTpId: COMPETITION_TP_ID,
      errors: [],
    });
    expect(matches.upsert).toHaveBeenCalledWith({
      competitionId: COMPETITION_ID,
      scheduledAt: new Date('2027-01-05T19:00:00Z'),
      name: 'Matchday 3',
      category: 'normal',
      externalIds: [{ externalSystemId: TP_SYSTEM_ID, externalId: '662797' }],
      teamEraIds: [],
    });
    expect(defined(matches.upsert.mock.calls[0]?.[0])).not.toHaveProperty(
      'playedAt',
    );
    expect(matchUpsert.syncPlannedParticipation).toHaveBeenCalledWith({
      match: plannedMatch(),
      matchId: MATCH_DB_ID,
      context: matchContext(),
      errors: [],
    });
  });

  it('clears any stored date of a match TP gives no date', async () => {
    const undated = plannedMatch();
    delete undated.scheduledDate;

    await write(undated);

    expect(matches.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ scheduledAt: null }),
    );
  });

  it('stores a playoff match with its category, told from its bracket and playoff places', async () => {
    matchUpsert.classifyMatch.mockReturnValue('season_semi_final');
    const semifinal = plannedMatch({ phaseOrder: 3 });

    await expect(write(semifinal)).resolves.toEqual({
      match: one,
      participation: one,
    });
    expect(matchUpsert.classifyMatch).toHaveBeenCalledWith({
      match: semifinal,
      bracket,
      playoffPlaces: 6,
      stagesUncertain: true,
      context: matchContext(),
      errors: [],
    });
    expect(matches.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'season_semi_final',
        scheduledAt: new Date('2027-01-05T19:00:00Z'),
      }),
    );
  });

  it('reports a match whose playoff stage cannot be told, and stores nothing', async () => {
    const error = { item: 1, message: 'its playoff stage could not be told' };
    matchUpsert.classifyMatch.mockImplementation(({ errors }) => {
      errors.push(error);
      return undefined;
    });

    await expect(write(plannedMatch({ phaseOrder: 2 }))).resolves.toEqual({
      match: { success: false, imported: 0, errors: [error] },
      participation: nothing,
    });
    expect(matches.upsert).not.toHaveBeenCalled();
    expect(matchUpsert.syncPlannedParticipation).not.toHaveBeenCalled();
  });

  it('records one error and writes nothing when a team cannot be resolved', async () => {
    const error = { item: 1, message: 'could not resolve the team era' };
    context.resolve.mockImplementation(({ errors }) => {
      errors.push(error);
      return Promise.resolve(undefined);
    });

    await expect(write()).resolves.toEqual({
      match: { success: false, imported: 0, errors: [error] },
      participation: nothing,
    });
    expect(matches.upsert).not.toHaveBeenCalled();
  });

  it('records one error and links no team when the upsert fails', async () => {
    matches.upsert.mockRejectedValue(new Error('boom'));

    await expect(write()).resolves.toEqual({
      match: {
        success: false,
        imported: 0,
        errors: [
          {
            item: { match: '662797' },
            message: 'Failed to upsert planned match 662797: boom',
          },
        ],
      },
      participation: nothing,
    });
    expect(matchUpsert.syncPlannedParticipation).not.toHaveBeenCalled();
  });

  it('reports a team link failure on participation', async () => {
    const error = { item: 1, message: 'link failed' };
    matchUpsert.syncPlannedParticipation.mockImplementation(({ errors }) => {
      errors.push(error);
      return Promise.resolve(false);
    });

    await expect(write()).resolves.toEqual({
      match: one,
      participation: { success: false, imported: 0, errors: [error] },
    });
  });
});

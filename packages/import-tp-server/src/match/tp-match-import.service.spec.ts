import type { ImportError } from '@blood-bowl-tracker/api-contract';
import {
  ImportResultService,
  UpsertRecorderService,
} from '@blood-bowl-tracker/import-shared';
import type { TpMatch } from '@blood-bowl-tracker/parse-tp';
import { MatchParserService } from '@blood-bowl-tracker/parse-tp';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { TpMatchEventsUpsertService } from './events/tp-match-events-upsert.service';
import {
  bracketMatch,
  COMPETITION_TP_ID,
  MATCH_DB_ID,
  matchContext,
  tpMatch,
  unplayedTpMatch,
} from './tp-match.test-helpers';
import { TpMatchContextService } from './tp-match-context.service';
import type { ImportMatchOptions } from './tp-match-import.service';
import { TpMatchImportService } from './tp-match-import.service';
import { TpMatchOutcomeService } from './tp-match-outcome.service';
import { TpMatchUpsertService } from './tp-match-upsert.service';
import { TpPlannedMatchUpsertService } from './tp-planned-match-upsert.service';
import type { TpStarPlayerHiresOutcome } from './tp-star-player-hires.service';
import { TpStarPlayerHiresService } from './tp-star-player-hires.service';

const nothing = { success: true, imported: 0, errors: [] };
const failure = (message: string): ImportError => ({ item: 1, message });
const NO_HIRES: TpStarPlayerHiresOutcome = {
  result: nothing,
  hiredStarPlayers: [],
};
const HIRES: TpStarPlayerHiresOutcome = {
  result: { success: true, imported: 1, errors: [] },
  hiredStarPlayers: [{ playerId: 900, created: true }],
};

describe('TpMatchImportService', () => {
  let service: TpMatchImportService;
  let parser: MockProxy<MatchParserService>;
  let context: MockProxy<TpMatchContextService>;
  let matchUpsert: MockProxy<TpMatchUpsertService>;
  let eventsUpsert: MockProxy<TpMatchEventsUpsertService>;
  let outcome: MockProxy<TpMatchOutcomeService>;
  let starPlayerHires: MockProxy<TpStarPlayerHiresService>;
  let plannedMatches: MockProxy<TpPlannedMatchUpsertService>;

  beforeEach(async () => {
    parser = mock<MatchParserService>();
    context = mock<TpMatchContextService>();
    matchUpsert = mock<TpMatchUpsertService>();
    eventsUpsert = mock<TpMatchEventsUpsertService>();
    outcome = mock<TpMatchOutcomeService>();
    context.resolve.mockResolvedValue(matchContext());
    matchUpsert.upsertMatch.mockResolvedValue({
      matchId: MATCH_DB_ID,
      awaitsBotNominations: false,
    });
    matchUpsert.syncParticipation.mockResolvedValue(true);
    eventsUpsert.upsertEvents.mockResolvedValue(14);
    outcome.resolveOutcome.mockResolvedValue(true);
    starPlayerHires = mock<TpStarPlayerHiresService>();
    starPlayerHires.importHires.mockResolvedValue(NO_HIRES);
    plannedMatches = mock<TpPlannedMatchUpsertService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpMatchImportService,
        ImportResultService,
        UpsertRecorderService,
        { provide: MatchParserService, useValue: parser },
        { provide: TpMatchContextService, useValue: context },
        { provide: TpMatchUpsertService, useValue: matchUpsert },
        { provide: TpMatchEventsUpsertService, useValue: eventsUpsert },
        { provide: TpMatchOutcomeService, useValue: outcome },
        { provide: TpStarPlayerHiresService, useValue: starPlayerHires },
        { provide: TpPlannedMatchUpsertService, useValue: plannedMatches },
      ],
    }).compile();
    service = moduleRef.get(TpMatchImportService);
  });

  const bracket = [bracketMatch()];
  const importMatch = (
    options: Pick<ImportMatchOptions, 'markForBotNominations'> = {},
  ) =>
    service.importMatch({
      ...options,
      match: tpMatch(),
      bracket,
      playoffPlaces: 6,
      stagesUncertain: true,
      competitionTpId: COMPETITION_TP_ID,
    });

  it('resolves the context, then imports the match, its participation, events and outcome', async () => {
    await expect(importMatch()).resolves.toEqual({
      match: { success: true, imported: 1, errors: [] },
      participation: { success: true, imported: 1, errors: [] },
      starPlayerHires: nothing,
      events: { success: true, imported: 14, errors: [] },
      outcome: { success: true, imported: 1, errors: [] },
      hiredStarPlayers: [],
    });
    expect(context.resolve).toHaveBeenCalledWith({
      match: tpMatch(),
      competitionTpId: COMPETITION_TP_ID,
      errors: [],
    });
    expect(matchUpsert.upsertMatch).toHaveBeenCalledWith({
      match: tpMatch(),
      bracket,
      playoffPlaces: 6,
      stagesUncertain: true,
      context: matchContext(),
      errors: [],
    });
    expect(eventsUpsert.upsertEvents).toHaveBeenCalledWith({
      match: tpMatch(),
      matchId: MATCH_DB_ID,
      context: matchContext(),
      errors: [],
    });
    expect(outcome.resolveOutcome).toHaveBeenCalledWith({
      match: tpMatch(),
      matchId: MATCH_DB_ID,
      context: matchContext(),
      errors: [],
    });
  });

  it('imports nothing when the context cannot be resolved', async () => {
    context.resolve.mockImplementation(({ errors }) => {
      errors.push(failure('competition not imported'));
      return Promise.resolve(undefined);
    });

    const result = await importMatch();

    expect(result.match).toEqual({
      success: false,
      imported: 0,
      errors: [failure('competition not imported')],
    });
    expect(result.participation).toEqual(nothing);
    expect(result.starPlayerHires).toEqual(nothing);
    expect(result.hiredStarPlayers).toEqual([]);
    expect(result.events).toEqual(nothing);
    expect(result.outcome).toEqual(nothing);
    expect(matchUpsert.upsertMatch).not.toHaveBeenCalled();
    expect(starPlayerHires.importHires).not.toHaveBeenCalled();
  });

  it("imports the match's star player hires under its context and returns them", async () => {
    starPlayerHires.importHires.mockResolvedValue(HIRES);

    const result = await importMatch();

    expect(starPlayerHires.importHires).toHaveBeenCalledWith({
      match: tpMatch(),
      context: matchContext(),
    });
    expect(result.starPlayerHires).toEqual(HIRES.result);
    expect(result.hiredStarPlayers).toEqual(HIRES.hiredStarPlayers);
  });

  it('keeps the star player hires when the match row is not written', async () => {
    starPlayerHires.importHires.mockResolvedValue(HIRES);
    matchUpsert.upsertMatch.mockResolvedValue(undefined);

    const result = await importMatch();

    expect(result.starPlayerHires).toEqual(HIRES.result);
    expect(result.hiredStarPlayers).toEqual(HIRES.hiredStarPlayers);
    expect(result.events).toEqual(nothing);
  });

  it('keeps the star player hires when participation is not linked', async () => {
    starPlayerHires.importHires.mockResolvedValue(HIRES);
    matchUpsert.syncParticipation.mockResolvedValue(false);

    const result = await importMatch();

    expect(result.starPlayerHires).toEqual(HIRES.result);
    expect(result.hiredStarPlayers).toEqual(HIRES.hiredStarPlayers);
  });

  it('stops after the match when it was not written', async () => {
    matchUpsert.upsertMatch.mockImplementation(({ errors }) => {
      errors.push(failure('unclassifiable'));
      return Promise.resolve(undefined);
    });

    const result = await importMatch();

    expect(result.match.success).toBe(false);
    expect(result.participation).toEqual(nothing);
    expect(matchUpsert.syncParticipation).not.toHaveBeenCalled();
  });

  it('skips events and outcome when participation failed', async () => {
    matchUpsert.syncParticipation.mockImplementation(({ errors }) => {
      errors.push(failure('link failed'));
      return Promise.resolve(false);
    });

    const result = await importMatch();

    expect(result.match.imported).toBe(1);
    expect(result.participation).toEqual({
      success: false,
      imported: 0,
      errors: [failure('link failed')],
    });
    expect(result.events).toEqual(nothing);
    expect(result.outcome).toEqual(nothing);
    expect(eventsUpsert.upsertEvents).not.toHaveBeenCalled();
    expect(outcome.resolveOutcome).not.toHaveBeenCalled();
  });

  it('reports an unresolved outcome without affecting the other stages', async () => {
    outcome.resolveOutcome.mockImplementation(({ errors }) => {
      errors.push(failure('undecidable'));
      return Promise.resolve(false);
    });

    const result = await importMatch();

    expect(result.events.imported).toBe(14);
    expect(result.outcome).toEqual({
      success: false,
      imported: 0,
      errors: [failure('undecidable')],
    });
  });

  it('stores a match with no recorded result as planned, with no events, outcome or hires', async () => {
    const one = { success: true, imported: 1, errors: [] };
    plannedMatches.importPlannedMatch.mockResolvedValue({
      match: one,
      participation: one,
    });
    const unplayed: TpMatch = {
      ...unplayedTpMatch(),
      scheduledDate: new Date('2027-01-05T19:00:00Z'),
    };

    await expect(
      service.importMatch({
        match: unplayed,
        bracket,
        playoffPlaces: 6,
        stagesUncertain: true,
        competitionTpId: COMPETITION_TP_ID,
      }),
    ).resolves.toEqual({
      match: one,
      participation: one,
      starPlayerHires: nothing,
      hiredStarPlayers: [],
      events: nothing,
      outcome: nothing,
    });
    expect(plannedMatches.importPlannedMatch).toHaveBeenCalledWith({
      match: unplayed,
      bracket,
      playoffPlaces: 6,
      stagesUncertain: true,
      competitionTpId: COMPETITION_TP_ID,
    });
    expect(context.resolve).not.toHaveBeenCalled();
    expect(starPlayerHires.importHires).not.toHaveBeenCalled();
    expect(matchUpsert.upsertMatch).not.toHaveBeenCalled();
  });

  it('stores no planned match for an unplayed one outside the bracket', async () => {
    const outside = {
      item: { match: 'x' },
      message: 'Skipping match x: not in the bracket.',
    };
    matchUpsert.outsideBracketError.mockReturnValue(outside);
    const unplayed = unplayedTpMatch();

    const result = await service.importMatch({
      match: unplayed,
      bracket,
      playoffPlaces: 6,
      stagesUncertain: true,
      competitionTpId: COMPETITION_TP_ID,
    });

    expect(result.match).toEqual({
      success: false,
      imported: 0,
      errors: [outside],
    });
    expect(matchUpsert.outsideBracketError).toHaveBeenCalledWith({
      match: unplayed,
      bracket,
    });
    expect(plannedMatches.importPlannedMatch).not.toHaveBeenCalled();
  });

  it('reports an unplayed match that could not be stored', async () => {
    const failed = {
      success: false,
      imported: 0,
      errors: [failure('its playoff stage could not be told')],
    };
    plannedMatches.importPlannedMatch.mockResolvedValue({
      match: failed,
      participation: nothing,
    });

    const result = await service.importMatch({
      match: unplayedTpMatch(),
      bracket,
      playoffPlaces: 6,
      stagesUncertain: true,
      competitionTpId: COMPETITION_TP_ID,
    });

    expect(result.match).toEqual(failed);
    expect(result.participation).toEqual(nothing);
  });

  it('stores no planned match for a played one', async () => {
    await importMatch();

    expect(plannedMatches.importPlannedMatch).not.toHaveBeenCalled();
  });

  describe('marking the match for bot nominations', () => {
    const MARK = { markForBotNominations: true };

    beforeEach(() => {
      matchUpsert.upsertMatch.mockResolvedValue({
        matchId: MATCH_DB_ID,
        awaitsBotNominations: true,
      });
    });

    it('is asked of the match upsert, and gives the id of a marked match', async () => {
      const result = await importMatch(MARK);

      expect(matchUpsert.upsertMatch).toHaveBeenCalledWith(
        expect.objectContaining(MARK),
      );
      expect(result.awaitingNominationsMatchId).toBe(MATCH_DB_ID);
    });

    it('gives no id for a match that is not marked', async () => {
      matchUpsert.upsertMatch.mockResolvedValue({
        matchId: MATCH_DB_ID,
        awaitsBotNominations: false,
      });

      expect(await importMatch(MARK)).not.toHaveProperty(
        'awaitingNominationsMatchId',
      );
    });

    it('gives no id when not asked for, even for a marked match', async () => {
      expect(await importMatch()).not.toHaveProperty(
        'awaitingNominationsMatchId',
      );
    });

    it('still gives the id when participation failed', async () => {
      matchUpsert.syncParticipation.mockResolvedValue(false);

      const result = await importMatch(MARK);

      expect(result.participation.imported).toBe(0);
      expect(result.awaitingNominationsMatchId).toBe(MATCH_DB_ID);
    });

    it('is not asked for a planned match, which gives no id', async () => {
      plannedMatches.importPlannedMatch.mockResolvedValue({
        match: nothing,
        participation: nothing,
      });

      const result = await service.importMatch({
        match: unplayedTpMatch(),
        bracket,
        playoffPlaces: 6,
        stagesUncertain: true,
        competitionTpId: COMPETITION_TP_ID,
        ...MARK,
      });

      expect(
        defined(plannedMatches.importPlannedMatch.mock.calls[0]?.[0]),
      ).not.toHaveProperty('markForBotNominations');
      expect(result).not.toHaveProperty('awaitingNominationsMatchId');
    });

    it('is never asked for by a raw match import', async () => {
      parser.parse.mockReturnValue(tpMatch());

      const result = await service.importRawMatch({
        content: {},
        bracket,
        playoffPlaces: 6,
        stagesUncertain: true,
        competitionTpId: COMPETITION_TP_ID,
      });

      expect(
        defined(matchUpsert.upsertMatch.mock.calls[0]?.[0]),
      ).not.toHaveProperty('markForBotNominations');
      expect(result).not.toHaveProperty('awaitingNominationsMatchId');
    });
  });

  describe('importRawMatch', () => {
    it('parses raw match JSON, then imports it', async () => {
      parser.parse.mockReturnValue(tpMatch());
      const content = { matchId: 1 };

      const result = await service.importRawMatch({
        content,
        bracket,
        playoffPlaces: 6,
        stagesUncertain: true,
        competitionTpId: COMPETITION_TP_ID,
      });

      expect(parser.parse).toHaveBeenCalledWith(content);
      expect(result.match.imported).toBe(1);
    });

    it('reports a parse failure in the match result and imports nothing', async () => {
      parser.parse.mockImplementation(() => {
        throw new Error('matchId: Required');
      });

      const result = await service.importRawMatch({
        content: {},
        bracket,
        playoffPlaces: 6,
        stagesUncertain: true,
        competitionTpId: COMPETITION_TP_ID,
      });

      expect(result.match).toEqual({
        success: false,
        imported: 0,
        errors: [
          {
            item: { competition: COMPETITION_TP_ID },
            message: 'Could not parse TP match: matchId: Required',
          },
        ],
      });
      expect(result.starPlayerHires).toEqual(nothing);
      expect(result.hiredStarPlayers).toEqual([]);
      expect(context.resolve).not.toHaveBeenCalled();
    });
  });
});

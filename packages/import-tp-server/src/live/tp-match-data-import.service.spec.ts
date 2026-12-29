import type {
  ImportResult,
  TpMatchImportResult,
} from '@blood-bowl-tracker/api-contract';
import { ImportResultService } from '@blood-bowl-tracker/import-shared';
import type { TpFetchSession } from '@blood-bowl-tracker/scrape-tp';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import {
  AWAY_ROSTER_ID,
  bracketMatch,
  HOME_ROSTER_ID,
  MATCH_TP_ID,
  tpMatch,
} from '../match/tp-match.test-helpers';
import { TpMatchImportService } from '../match/tp-match-import.service';
import type { TpBracket } from './tp-bracket-fetch.service';
import { TpFetchCache } from './tp-fetch-cache';
import type { TpFetchTeamImportResult } from './tp-fetch-team-import.service';
import { TpFetchTeamImportService } from './tp-fetch-team-import.service';
import { TpMatchDataImportService } from './tp-match-data-import.service';
import { TpMatchFetchService } from './tp-match-fetch.service';

const nothing: ImportResult = { success: true, imported: 0, errors: [] };
const one: ImportResult = { success: true, imported: 1, errors: [] };
const teamImported: TpFetchTeamImportResult = {
  team: one,
  players: one,
  era: 'Fourth era',
  teamEra: { id: 31, eraId: 40 },
  sppPlayers: [],
};
const teamNotImported: TpFetchTeamImportResult = {
  team: {
    success: false,
    imported: 0,
    errors: [{ item: 1, message: 'no coach' }],
  },
  players: nothing,
  era: undefined,
  teamEra: undefined,
  sppPlayers: [],
};
const notAttemptedTeam: TpFetchTeamImportResult = {
  team: nothing,
  players: nothing,
  era: undefined,
  teamEra: undefined,
  sppPlayers: [],
};
const BRACKET: TpBracket = {
  tournament: {
    id: 18442,
    name: 'Säsong 30',
    ruleSet: 25,
    phases: [],
    categoryIds: [22308],
    playoffPlaces: 6,
  },
  matches: [bracketMatch(), bracketMatch({ id: '662797', winner: undefined })],
  unplayedMatches: [],
  playedDates: [new Date('2026-06-13')],
  complete: true,
  stagesUncertain: true,
  fetchStartedAt: new Date('2026-12-22T10:00:00Z'),
};
const CORE: TpMatchImportResult = {
  match: one,
  participation: one,
  starPlayerHires: one,
  events: { success: true, imported: 14, errors: [] },
  outcome: one,
  hiredStarPlayers: [],
};

describe('TpMatchDataImportService', () => {
  let service: TpMatchDataImportService;
  let session: MockProxy<TpFetchSession>;
  let matchFetch: MockProxy<TpMatchFetchService>;
  let teamImport: MockProxy<TpFetchTeamImportService>;
  let matchImport: MockProxy<TpMatchImportService>;

  beforeEach(async () => {
    session = mock<TpFetchSession>();
    matchFetch = mock<TpMatchFetchService>();
    teamImport = mock<TpFetchTeamImportService>();
    matchImport = mock<TpMatchImportService>();
    matchFetch.fetchMatch.mockResolvedValue(tpMatch());
    teamImport.importTeam.mockResolvedValue(teamImported);
    matchImport.importMatch.mockResolvedValue(CORE);
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpMatchDataImportService,
        ImportResultService,
        { provide: TpMatchFetchService, useValue: matchFetch },
        { provide: TpFetchTeamImportService, useValue: teamImport },
        { provide: TpMatchImportService, useValue: matchImport },
      ],
    }).compile();
    service = moduleRef.get(TpMatchDataImportService);
  });

  const teamOptions = () => ({
    matchId: MATCH_TP_ID,
    tournamentSlug: 's30',
    era: undefined,
    session,
    fetchCache: undefined,
  });

  describe('importTeams', () => {
    it("passes the run's fetch cache to the match fetch and both team imports", async () => {
      const fetchCache = new TpFetchCache();

      await service.importTeams({ ...teamOptions(), fetchCache });

      expect(matchFetch.fetchMatch.mock.calls[0]?.[0].fetchCache).toBe(
        fetchCache,
      );
      expect(teamImport.importTeam.mock.calls[0]?.[0].fetchCache).toBe(
        fetchCache,
      );
      expect(teamImport.importTeam.mock.calls[1]?.[0].fetchCache).toBe(
        fetchCache,
      );
    });

    it("fetches the match, then imports the home team and the away team in the home team's era, through the given session", async () => {
      await expect(service.importTeams(teamOptions())).resolves.toEqual({
        matchFetch: nothing,
        homeTeam: teamImported,
        awayTeam: teamImported,
        ready: { match: tpMatch(), era: 'Fourth era' },
      });
      expect(matchFetch.fetchMatch).toHaveBeenCalledWith({
        matchId: MATCH_TP_ID,
        tournamentSlug: 's30',
        errors: [],
        session,
      });
      expect(teamImport.importTeam).toHaveBeenNthCalledWith(1, {
        rosterId: HOME_ROSTER_ID,
        era: undefined,
        session,
        matchEmbeddedPlayers: tpMatch().homeRosterPlayers,
      });
      expect(teamImport.importTeam).toHaveBeenNthCalledWith(2, {
        rosterId: AWAY_ROSTER_ID,
        era: 'Fourth era',
        session,
        matchEmbeddedPlayers: tpMatch().awayRosterPlayers,
      });
    });

    it('passes an explicit era to the home team', async () => {
      await service.importTeams({ ...teamOptions(), era: 'Fourth era' });

      expect(teamImport.importTeam).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ era: 'Fourth era' }),
      );
    });

    it('reports a match fetch failure and imports no team', async () => {
      matchFetch.fetchMatch.mockImplementation(({ errors }) => {
        errors.push({ item: { matchId: MATCH_TP_ID }, message: 'status 403' });
        return Promise.resolve(undefined);
      });

      await expect(service.importTeams(teamOptions())).resolves.toEqual({
        matchFetch: {
          success: false,
          imported: 0,
          errors: [{ item: { matchId: MATCH_TP_ID }, message: 'status 403' }],
        },
        homeTeam: notAttemptedTeam,
        awayTeam: notAttemptedTeam,
        ready: undefined,
      });
      expect(teamImport.importTeam).not.toHaveBeenCalled();
    });

    it('refuses a match with no recorded result', async () => {
      matchFetch.fetchMatch.mockResolvedValue(tpMatch({ winner: undefined }));

      const result = await service.importTeams(teamOptions());

      expect(result.matchFetch).toEqual({
        success: false,
        imported: 0,
        errors: [
          {
            item: { matchId: MATCH_TP_ID },
            message: `TP match ${MATCH_TP_ID} is not completed yet (it has no recorded result); only completed matches are imported.`,
          },
        ],
      });
      expect(result.ready).toBeUndefined();
      expect(teamImport.importTeam).not.toHaveBeenCalled();
    });

    it('imports both teams of a match with no recorded result when told to accept it', async () => {
      const unplayed = tpMatch({ winner: undefined });
      matchFetch.fetchMatch.mockResolvedValue(unplayed);

      await expect(
        service.importTeams({ ...teamOptions(), acceptUnplayed: true }),
      ).resolves.toEqual({
        matchFetch: nothing,
        homeTeam: teamImported,
        awayTeam: teamImported,
        ready: { match: unplayed, era: 'Fourth era' },
      });
      expect(teamImport.importTeam).toHaveBeenCalledTimes(2);
    });

    it('still reports a failed match fetch when told to accept an unplayed match', async () => {
      const failure = { item: { matchId: MATCH_TP_ID }, message: 'refused' };
      matchFetch.fetchMatch.mockImplementation(({ errors }) => {
        errors.push(failure);
        return Promise.resolve(undefined);
      });

      const result = await service.importTeams({
        ...teamOptions(),
        acceptUnplayed: true,
      });

      expect(result.matchFetch.errors).toEqual([failure]);
      expect(result.ready).toBeUndefined();
      expect(teamImport.importTeam).not.toHaveBeenCalled();
    });

    it('stops after a home team that was not imported', async () => {
      teamImport.importTeam.mockResolvedValue(teamNotImported);

      await expect(service.importTeams(teamOptions())).resolves.toEqual({
        matchFetch: nothing,
        homeTeam: teamNotImported,
        awayTeam: notAttemptedTeam,
        ready: undefined,
      });
      expect(teamImport.importTeam).toHaveBeenCalledTimes(1);
    });

    it('is not ready when the away team was not imported', async () => {
      teamImport.importTeam
        .mockResolvedValueOnce(teamImported)
        .mockResolvedValueOnce(teamNotImported);

      await expect(service.importTeams(teamOptions())).resolves.toEqual({
        matchFetch: nothing,
        homeTeam: teamImported,
        awayTeam: teamNotImported,
        ready: undefined,
      });
    });
  });

  describe('writeMatch', () => {
    it("imports the match through the shared core, under the bracket's competition", async () => {
      await expect(
        service.writeMatch({
          match: tpMatch(),
          bracket: BRACKET,
        }),
      ).resolves.toEqual(CORE);
      expect(matchImport.importMatch).toHaveBeenCalledWith({
        match: tpMatch(),
        bracket: BRACKET.matches,
        playoffPlaces: 6,
        stagesUncertain: true,
        competitionTpId: 18442,
        markForBotNominations: true,
      });
    });
  });

  describe('importMatchData', () => {
    it("passes the run's fetch cache on to the match fetch and team imports", async () => {
      const fetchCache = new TpFetchCache();

      await service.importMatchData({
        ...teamOptions(),
        bracket: BRACKET,
        fetchCache,
      });

      expect(matchFetch.fetchMatch.mock.calls[0]?.[0].fetchCache).toBe(
        fetchCache,
      );
      expect(teamImport.importTeam.mock.calls[0]?.[0].fetchCache).toBe(
        fetchCache,
      );
    });

    it('imports both teams, then the match against the given bracket', async () => {
      await expect(
        service.importMatchData({ ...teamOptions(), bracket: BRACKET }),
      ).resolves.toEqual({
        homeTeam: teamImported,
        awayTeam: teamImported,
        ...CORE,
      });
      expect(matchImport.importMatch).toHaveBeenCalledWith({
        match: tpMatch(),
        bracket: BRACKET.matches,
        playoffPlaces: 6,
        stagesUncertain: true,
        competitionTpId: 18442,
        markForBotNominations: true,
      });
    });

    it('writes no match when its teams are not ready, reporting the match fetch on the match stage', async () => {
      matchFetch.fetchMatch.mockImplementation(({ errors }) => {
        errors.push({ item: { matchId: MATCH_TP_ID }, message: 'status 403' });
        return Promise.resolve(undefined);
      });

      await expect(
        service.importMatchData({ ...teamOptions(), bracket: BRACKET }),
      ).resolves.toEqual({
        homeTeam: notAttemptedTeam,
        awayTeam: notAttemptedTeam,
        match: {
          success: false,
          imported: 0,
          errors: [{ item: { matchId: MATCH_TP_ID }, message: 'status 403' }],
        },
        participation: nothing,
        starPlayerHires: nothing,
        hiredStarPlayers: [],
        events: nothing,
        outcome: nothing,
      });
      expect(matchImport.importMatch).not.toHaveBeenCalled();
    });
  });
});

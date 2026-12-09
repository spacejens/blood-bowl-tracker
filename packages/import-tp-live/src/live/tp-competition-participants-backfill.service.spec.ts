import type {
  ImportError,
  ImportResult,
  TpCompetitionAward,
} from '@blood-bowl-tracker/api-contract';
import { ImportResultService } from '@blood-bowl-tracker/import-shared';
import type { TpInscriptionTeam } from '@blood-bowl-tracker/parse-tp';
import type { TpFetchSession } from '@blood-bowl-tracker/scrape-tp';
import { TpBlockedError } from '@blood-bowl-tracker/scrape-tp';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { upsertedCompetition } from '../competition/tp-competition.test-helpers';
import { TpCompetitionParticipantsService } from '../competition/tp-competition-participants.service';
import { TpCompetitionTrophyAwardsService } from '../competition/tp-competition-trophy-awards.service';
import { TpAwardsFetchService } from './tp-awards-fetch.service';
import { TpCompetitionParticipantsBackfillService } from './tp-competition-participants-backfill.service';
import { TpFetchNotes } from './tp-fetch-notes';
import type { TpImportProgress } from './tp-import-progress';
import { TpInscriptionsFetchService } from './tp-inscriptions-fetch.service';
import type { TpLiveTeamImportResult } from './tp-live-team-import.service';
import { TpLiveTeamImportService } from './tp-live-team-import.service';

const EXTERNAL_SYSTEM_NAME = 'some-external-system';

const nothing: ImportResult = { success: true, imported: 0, errors: [] };
const one: ImportResult = { success: true, imported: 1, errors: [] };
const teamImported: TpLiveTeamImportResult = {
  team: one,
  players: one,
  era: 'Fourth era',
  teamEra: { id: 31, eraId: 40 },
  sppPlayers: [],
};
const teamNotImported: TpLiveTeamImportResult = {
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
const AWARD: TpCompetitionAward = {
  id: 24112,
  awardType: 1,
  rosterId: '179769',
};
const LINKED = new Map([
  ['163386', 31],
  ['179769', 32],
]);
const INSCRIPTION_TEAMS: TpInscriptionTeam[] = [
  { inscriptionId: 1, rosterId: '163386' },
  { inscriptionId: 2, rosterId: '179769' },
];
const fetchFailure: ImportError = { item: 1, message: 'status 429' };

describe('TpCompetitionParticipantsBackfillService', () => {
  let service: TpCompetitionParticipantsBackfillService;
  let session: MockProxy<TpFetchSession>;
  let inscriptionsFetch: MockProxy<TpInscriptionsFetchService>;
  let awardsFetch: MockProxy<TpAwardsFetchService>;
  let teamImport: MockProxy<TpLiveTeamImportService>;
  let participants: MockProxy<TpCompetitionParticipantsService>;
  let trophyAwards: MockProxy<TpCompetitionTrophyAwardsService>;

  beforeEach(async () => {
    session = mock<TpFetchSession>();
    inscriptionsFetch = mock<TpInscriptionsFetchService>();
    awardsFetch = mock<TpAwardsFetchService>();
    teamImport = mock<TpLiveTeamImportService>();
    participants = mock<TpCompetitionParticipantsService>();
    trophyAwards = mock<TpCompetitionTrophyAwardsService>();
    inscriptionsFetch.fetchParticipants.mockResolvedValue(INSCRIPTION_TEAMS);
    teamImport.importTeam.mockResolvedValue(teamImported);
    participants.linkParticipants.mockResolvedValue(LINKED);
    awardsFetch.fetchAwards.mockResolvedValue([AWARD]);
    trophyAwards.importAwards.mockResolvedValue(1);
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpCompetitionParticipantsBackfillService,
        ImportResultService,
        { provide: TpInscriptionsFetchService, useValue: inscriptionsFetch },
        { provide: TpAwardsFetchService, useValue: awardsFetch },
        { provide: TpLiveTeamImportService, useValue: teamImport },
        { provide: TpCompetitionParticipantsService, useValue: participants },
        {
          provide: TpCompetitionTrophyAwardsService,
          useValue: trophyAwards,
        },
      ],
    }).compile();
    service = moduleRef.get(TpCompetitionParticipantsBackfillService);
  });

  describe('importRegisteredTeams', () => {
    const importRegisteredTeams = (era?: string) =>
      service.importRegisteredTeams({
        tournamentSlug: 's30',
        categoryIds: [22308],
        era,
        externalSystemName: EXTERNAL_SYSTEM_NAME,
        session,
      });

    it('fetches the inscriptions, then imports each registered team in order, through the given session', async () => {
      await expect(importRegisteredTeams('Fourth era')).resolves.toEqual({
        rosterIds: ['163386', '179769'],
        inscriptionTeams: INSCRIPTION_TEAMS,
        teams: [
          { rosterId: '163386', ...teamImported },
          { rosterId: '179769', ...teamImported },
        ],
        errors: [],
      });
      expect(inscriptionsFetch.fetchParticipants).toHaveBeenCalledWith({
        tournamentSlug: 's30',
        categoryIds: [22308],
        errors: [],
        session,
      });
      expect(teamImport.importTeam).toHaveBeenNthCalledWith(1, {
        rosterId: '163386',
        era: 'Fourth era',
        externalSystemName: EXTERNAL_SYSTEM_NAME,
        session,
      });
      expect(teamImport.importTeam).toHaveBeenNthCalledWith(2, {
        rosterId: '179769',
        era: 'Fourth era',
        externalSystemName: EXTERNAL_SYSTEM_NAME,
        session,
      });
    });

    it("passes the run's notes to every team import", async () => {
      const notes = new TpFetchNotes();

      await service.importRegisteredTeams({
        tournamentSlug: 's30',
        categoryIds: [22308],
        externalSystemName: EXTERNAL_SYSTEM_NAME,
        session,
        notes,
      });

      expect(teamImport.importTeam).toHaveBeenCalledTimes(2);
      for (const [options] of teamImport.importTeam.mock.calls) {
        expect(options.notes).toBe(notes);
      }
    });

    it('leaves each team to resolve its own era when none is given', async () => {
      await importRegisteredTeams();

      expect(teamImport.importTeam).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ era: undefined }),
      );
    });

    it('keeps a team that was not imported, and carries on', async () => {
      teamImport.importTeam
        .mockResolvedValueOnce(teamNotImported)
        .mockResolvedValueOnce(teamImported);

      const result = await importRegisteredTeams('Fourth era');

      expect(result.teams).toEqual([
        { rosterId: '163386', ...teamNotImported },
        { rosterId: '179769', ...teamImported },
      ]);
    });

    it('stops at a TP block, importing no further team', async () => {
      const blocked = new TpBlockedError(new Date('2026-09-29T12:05:00Z'));
      teamImport.importTeam.mockRejectedValueOnce(blocked);

      await expect(importRegisteredTeams()).rejects.toBe(blocked);
      expect(teamImport.importTeam).toHaveBeenCalledTimes(1);
    });

    it('reports an inscriptions fetch failure and imports no team', async () => {
      inscriptionsFetch.fetchParticipants.mockImplementation(({ errors }) => {
        errors.push(fetchFailure);
        return Promise.resolve(undefined);
      });

      await expect(importRegisteredTeams('Fourth era')).resolves.toEqual({
        rosterIds: undefined,
        inscriptionTeams: undefined,
        teams: [],
        errors: [fetchFailure],
      });
      expect(teamImport.importTeam).not.toHaveBeenCalled();
    });

    it('reports the teams stage at its start and after each team, failed ones included', async () => {
      teamImport.importTeam
        .mockResolvedValueOnce(teamNotImported)
        .mockResolvedValueOnce(teamImported);
      const onProgress = vi.fn<(progress: TpImportProgress) => void>();

      await service.importRegisteredTeams({
        tournamentSlug: 's30',
        categoryIds: [22308],
        externalSystemName: EXTERNAL_SYSTEM_NAME,
        session,
        onProgress,
      });

      expect(onProgress.mock.calls).toEqual([
        [{ stage: 'teams', done: 0, total: 2 }],
        [{ stage: 'teams', done: 1, total: 2 }],
        [{ stage: 'teams', done: 2, total: 2 }],
      ]);
    });

    it('reports nothing when the inscriptions fetch failed', async () => {
      inscriptionsFetch.fetchParticipants.mockResolvedValue(undefined);
      const onProgress = vi.fn<(progress: TpImportProgress) => void>();

      await service.importRegisteredTeams({
        tournamentSlug: 's30',
        categoryIds: [22308],
        externalSystemName: EXTERNAL_SYSTEM_NAME,
        session,
        onProgress,
      });

      expect(onProgress).not.toHaveBeenCalled();
    });
  });

  describe('backfill', () => {
    const backfill = () =>
      service.backfill({
        tournamentSlug: 's30',
        categoryIds: [22308],
        era: 'Fourth era',
        externalSystemName: EXTERNAL_SYSTEM_NAME,
        session,
        competition: upsertedCompetition({ created: true }),
      });

    it('imports the registered teams, links them to the competition, then records its awards', async () => {
      await expect(backfill()).resolves.toEqual({
        teams: [
          { rosterId: '163386', ...teamImported },
          { rosterId: '179769', ...teamImported },
        ],
        participation: { success: true, imported: 2, errors: [] },
        trophyAwards: one,
        awardsFetched: 1,
      });
      expect(teamImport.importTeam).toHaveBeenCalledWith(
        expect.objectContaining({ era: 'Fourth era', session }),
      );
      expect(participants.linkParticipants).toHaveBeenCalledWith({
        competition: upsertedCompetition({ created: true }),
        participantRosterIds: ['163386', '179769'],
        errors: [],
      });
      expect(awardsFetch.fetchAwards).toHaveBeenCalledWith({
        tournamentSlug: 's30',
        errors: [],
        session,
        inscriptionTeams: INSCRIPTION_TEAMS,
      });
      expect(trophyAwards.importAwards).toHaveBeenCalledWith({
        competition: upsertedCompetition({ created: true }),
        awards: [AWARD],
        teamEraIdsByRosterId: LINKED,
        errors: [],
      });
    });

    it('imports and links a team registered in two categories once, while its awards see both inscriptions', async () => {
      const twice: TpInscriptionTeam[] = [
        { inscriptionId: 1, rosterId: '163386' },
        { inscriptionId: 2, rosterId: '179769' },
        { inscriptionId: 3, rosterId: '163386' },
      ];
      inscriptionsFetch.fetchParticipants.mockResolvedValue(twice);

      await backfill();

      expect(teamImport.importTeam).toHaveBeenCalledTimes(2);
      expect(participants.linkParticipants).toHaveBeenCalledWith(
        expect.objectContaining({ participantRosterIds: ['163386', '179769'] }),
      );
      // An award through the later inscription 3 still finds its team.
      expect(awardsFetch.fetchAwards).toHaveBeenCalledWith(
        expect.objectContaining({ inscriptionTeams: twice }),
      );
    });

    it("passes the run's notes to every team import", async () => {
      const notes = new TpFetchNotes();

      await service.backfill({
        tournamentSlug: 's30',
        categoryIds: [22308],
        era: 'Fourth era',
        externalSystemName: EXTERNAL_SYSTEM_NAME,
        session,
        competition: upsertedCompetition({ created: true }),
        notes,
      });

      expect(teamImport.importTeam).toHaveBeenCalledTimes(2);
      for (const [options] of teamImport.importTeam.mock.calls) {
        expect(options.notes).toBe(notes);
      }
    });

    it('links no team and records no award when the inscriptions fetch fails', async () => {
      inscriptionsFetch.fetchParticipants.mockImplementation(({ errors }) => {
        errors.push(fetchFailure);
        return Promise.resolve(undefined);
      });

      await expect(backfill()).resolves.toEqual({
        teams: [],
        participation: { success: false, imported: 0, errors: [fetchFailure] },
        trophyAwards: nothing,
        awardsFetched: undefined,
      });
      expect(participants.linkParticipants).not.toHaveBeenCalled();
      expect(awardsFetch.fetchAwards).not.toHaveBeenCalled();
    });

    it('records no award when linking the teams fails', async () => {
      participants.linkParticipants.mockImplementation(({ errors }) => {
        errors.push(fetchFailure);
        return Promise.resolve(undefined);
      });

      const result = await backfill();

      expect(result.participation).toEqual({
        success: false,
        imported: 0,
        errors: [fetchFailure],
      });
      expect(result.trophyAwards).toEqual(nothing);
      expect(awardsFetch.fetchAwards).not.toHaveBeenCalled();
    });

    it('reports an awards fetch failure on the trophy awards and records none', async () => {
      awardsFetch.fetchAwards.mockImplementation(({ errors }) => {
        errors.push(fetchFailure);
        return Promise.resolve(undefined);
      });

      const result = await backfill();

      expect(result.trophyAwards).toEqual({
        success: false,
        imported: 0,
        errors: [fetchFailure],
      });
      expect(trophyAwards.importAwards).not.toHaveBeenCalled();
      expect(result.awardsFetched).toBeUndefined();
    });

    it('reports zero fetched awards, not an unknown count, when TP has none yet', async () => {
      awardsFetch.fetchAwards.mockResolvedValue([]);
      trophyAwards.importAwards.mockResolvedValue(0);

      const result = await backfill();

      expect(result.awardsFetched).toBe(0);
    });

    it('reports no fetched award count when linking the teams fails', async () => {
      participants.linkParticipants.mockResolvedValue(undefined);

      const result = await backfill();

      expect(result.awardsFetched).toBeUndefined();
    });

    it('stops at a TP block instead of reporting it, linking nothing', async () => {
      const blocked = new TpBlockedError(new Date('2026-09-29T12:05:00Z'));
      teamImport.importTeam.mockRejectedValueOnce(blocked);

      await expect(backfill()).rejects.toBe(blocked);
      expect(teamImport.importTeam).toHaveBeenCalledTimes(1);
      expect(participants.linkParticipants).not.toHaveBeenCalled();
    });

    it('catches an unexpected exception instead of throwing, keeping the imported teams', async () => {
      participants.linkParticipants.mockRejectedValue(new Error('db down'));

      await expect(backfill()).resolves.toEqual({
        teams: [
          { rosterId: '163386', ...teamImported },
          { rosterId: '179769', ...teamImported },
        ],
        participation: {
          success: false,
          imported: 0,
          errors: [
            {
              item: { tournamentSlug: 's30' },
              message:
                'Unexpected error backfilling the registered teams of competition s30: db down',
            },
          ],
        },
        trophyAwards: nothing,
        awardsFetched: undefined,
      });
    });

    it('reports the teams stage through the registered-teams import', async () => {
      const onProgress = vi.fn<(progress: TpImportProgress) => void>();

      await service.backfill({
        tournamentSlug: 's30',
        categoryIds: [22308],
        era: 'Fourth era',
        externalSystemName: EXTERNAL_SYSTEM_NAME,
        session,
        competition: upsertedCompetition(),
        onProgress,
      });

      expect(onProgress).toHaveBeenLastCalledWith({
        stage: 'teams',
        done: 2,
        total: 2,
      });
    });
  });
});

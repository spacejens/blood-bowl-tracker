import type {
  ImportError,
  ImportResult,
} from '@blood-bowl-tracker/api-contract';
import { ImportResultService } from '@blood-bowl-tracker/import-shared';
import type { TpRoster, TpRosterPlayer } from '@blood-bowl-tracker/parse-tp';
import { TpIdShapeService } from '@blood-bowl-tracker/parse-tp';
import type { TpFetchSession } from '@blood-bowl-tracker/scrape-tp';
import { TpBlockedError } from '@blood-bowl-tracker/scrape-tp';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { TpRosterImportService } from '../roster/tp-roster-import.service';
import { TpEraResolutionService } from './tp-era-resolution.service';
import { TpFetchNotes } from './tp-fetch-notes';
import { TpLiveTeamImportService } from './tp-live-team-import.service';
import type { TpLivePlayerSppFacts } from './tp-player-spp-facts.service';
import { TpPlayerSppFactsService } from './tp-player-spp-facts.service';
import { TpRosterFetchService } from './tp-roster-fetch.service';

const EXTERNAL_SYSTEM_NAME = 'some-external-system';

const ROSTER: TpRoster = {
  id: '163386',
  teamName: 'Da Boyz',
  teamRaceCode: 'Orc',
  raceName: 'Orc',
  coachTpId: 'guid-c',
  coachName: 'Coach C',
  positions: [],
  starPositions: [],
  players: [],
};

const CONTENT = { raw: 'roster' };
const FETCHED = { roster: ROSTER, content: CONTENT };

const TEAM_RESULT: ImportResult = { success: true, imported: 1, errors: [] };
const PLAYERS_RESULT: ImportResult = {
  success: true,
  imported: 11,
  errors: [],
};
const TEAM_ERA = { id: 31, eraId: 40 };

describe('TpLiveTeamImportService', () => {
  let service: TpLiveTeamImportService;
  let rosterFetch: MockProxy<TpRosterFetchService>;
  let eraResolution: MockProxy<TpEraResolutionService>;
  let rosterImport: MockProxy<TpRosterImportService>;
  let sppFacts: MockProxy<TpPlayerSppFactsService>;

  beforeEach(async () => {
    rosterFetch = mock<TpRosterFetchService>();
    eraResolution = mock<TpEraResolutionService>();
    rosterImport = mock<TpRosterImportService>();
    sppFacts = mock<TpPlayerSppFactsService>();
    sppFacts.collect.mockReturnValue([]);
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpLiveTeamImportService,
        // Pure and dependency-free (CLAUDE.md carve-out).
        TpIdShapeService,
        { provide: TpRosterFetchService, useValue: rosterFetch },
        { provide: TpEraResolutionService, useValue: eraResolution },
        { provide: TpRosterImportService, useValue: rosterImport },
        { provide: TpPlayerSppFactsService, useValue: sppFacts },
        ImportResultService,
      ],
    }).compile();
    service = moduleRef.get(TpLiveTeamImportService);
  });

  function stubHappyPath(): void {
    rosterFetch.fetchRoster.mockResolvedValue(FETCHED);
    eraResolution.resolveEra.mockResolvedValue('Fourth era');
    rosterImport.importRoster.mockResolvedValue({
      team: TEAM_RESULT,
      players: PLAYERS_RESULT,
      teamEras: [],
      teamEra: TEAM_ERA,
      importedPlayers: [],
    });
  }

  it("passes the run's notes to the roster fetch, and still imports the roster on every call", async () => {
    stubHappyPath();
    const notes = new TpFetchNotes();

    await service.importTeam({
      rosterId: '163386',
      externalSystemName: EXTERNAL_SYSTEM_NAME,
      notes,
    });
    await service.importTeam({
      rosterId: '163386',
      externalSystemName: EXTERNAL_SYSTEM_NAME,
      notes,
    });

    expect(rosterFetch.fetchRoster).toHaveBeenCalledTimes(2);
    for (const [options] of rosterFetch.fetchRoster.mock.calls) {
      expect(options.notes).toBe(notes);
    }
    expect(eraResolution.resolveEra).toHaveBeenCalledTimes(2);
    expect(rosterImport.importRoster).toHaveBeenCalledTimes(2);
  });

  it('fetches the roster, resolves its era, then imports the team and its players', async () => {
    stubHappyPath();

    const result = await service.importTeam({
      rosterId: '163386',
      externalSystemName: EXTERNAL_SYSTEM_NAME,
    });

    expect(result).toEqual({
      team: TEAM_RESULT,
      players: PLAYERS_RESULT,
      era: 'Fourth era',
      teamEra: TEAM_ERA,
      sppPlayers: [],
    });
    expect(rosterFetch.fetchRoster).toHaveBeenCalledWith({
      rosterId: '163386',
      errors: [],
      session: undefined,
    });
    expect(eraResolution.resolveEra).toHaveBeenCalledWith({
      roster: ROSTER,
      era: undefined,
      externalSystemName: EXTERNAL_SYSTEM_NAME,
      errors: [],
    });
    expect(rosterImport.importRoster).toHaveBeenCalledWith({
      roster: ROSTER,
      era: 'Fourth era',
      externalSystemName: EXTERNAL_SYSTEM_NAME,
      rawContent: CONTENT,
      confirmNewAdvancements: true,
    });
  });

  describe('a roster fetched by one id that TP names by another', () => {
    const UUID = 'bdc37d92-e867-4968-b3aa-ced1ff984414';
    const fetchAs = async (rosterId: string, ownId: string) => {
      stubHappyPath();
      rosterFetch.fetchRoster.mockResolvedValue({
        roster: { ...ROSTER, id: ownId },
        content: CONTENT,
      });
      await service.importTeam({
        rosterId,
        externalSystemName: EXTERNAL_SYSTEM_NAME,
      });
      return rosterImport.importRoster.mock.calls[0][0];
    };

    it("passes the numeric id it was fetched by as the UUID team's old id", async () => {
      await expect(fetchAs('220540', UUID)).resolves.toEqual(
        expect.objectContaining({ legacyTpId: '220540' }),
      );
    });

    it('passes no old id for a roster fetched by its own UUID', async () => {
      await expect(fetchAs(UUID, UUID)).resolves.not.toHaveProperty(
        'legacyTpId',
      );
    });

    it('passes no old id for a roster fetched by its own numeric id', async () => {
      await expect(fetchAs('163386', '163386')).resolves.not.toHaveProperty(
        'legacyTpId',
      );
    });
  });

  it('imports the team with no competition attached', async () => {
    stubHappyPath();

    await service.importTeam({
      rosterId: '163386',
      externalSystemName: EXTERNAL_SYSTEM_NAME,
    });

    // Exactly { roster, era, externalSystemName, rawContent,
    // confirmNewAdvancements }: a live team import needs no competition.
    expect(rosterImport.importRoster).toHaveBeenCalledWith({
      roster: ROSTER,
      era: 'Fourth era',
      externalSystemName: EXTERNAL_SYSTEM_NAME,
      rawContent: CONTENT,
      confirmNewAdvancements: true,
    });
  });

  it('passes an explicit era and a caller-supplied session through', async () => {
    rosterFetch.fetchRoster.mockResolvedValue(FETCHED);
    eraResolution.resolveEra.mockResolvedValue('Fifth era');
    rosterImport.importRoster.mockResolvedValue({
      team: TEAM_RESULT,
      players: PLAYERS_RESULT,
      teamEras: [],
      teamEra: TEAM_ERA,
      importedPlayers: [],
    });
    const session = mock<TpFetchSession>();

    await service.importTeam({
      rosterId: '163386',
      era: 'Fourth era',
      externalSystemName: EXTERNAL_SYSTEM_NAME,
      session,
    });

    expect(rosterFetch.fetchRoster).toHaveBeenCalledWith(
      expect.objectContaining({ session }),
    );
    expect(eraResolution.resolveEra).toHaveBeenCalledWith(
      expect.objectContaining({ era: 'Fourth era' }),
    );
  });

  it('reports a fetch or parse failure in the team result and imports nothing', async () => {
    const fetchError: ImportError = {
      item: { rosterId: '163386' },
      message: 'Could not fetch TP roster 163386: status 403',
    };
    rosterFetch.fetchRoster.mockImplementation(({ errors }) => {
      errors.push(fetchError);
      return Promise.resolve(undefined);
    });

    const result = await service.importTeam({
      rosterId: '163386',
      externalSystemName: EXTERNAL_SYSTEM_NAME,
    });

    expect(result.team.success).toBe(false);
    expect(result.team.errors).toHaveLength(1);
    expect(result.team.errors[0].message).toBe(
      'Could not fetch TP roster 163386: status 403',
    );
    expect(result.players.success).toBe(true);
    expect(result.players.imported).toBe(0);
    expect(result.era).toBeUndefined();
    expect(result).toHaveProperty('teamEra', undefined);
    expect(eraResolution.resolveEra).not.toHaveBeenCalled();
    expect(rosterImport.importRoster).not.toHaveBeenCalled();
  });

  it('reports an era resolution failure in the team result and imports nothing', async () => {
    const eraError: ImportError = {
      item: { team: '163386', teamRaceCode: 'Orc', ongoingEras: [] },
      message:
        'Could not resolve an era for team "Da Boyz": race "Orc" has no ongoing era',
    };
    rosterFetch.fetchRoster.mockResolvedValue(FETCHED);
    eraResolution.resolveEra.mockImplementation(({ errors }) => {
      errors.push(eraError);
      return Promise.resolve(undefined);
    });

    const result = await service.importTeam({
      rosterId: '163386',
      externalSystemName: EXTERNAL_SYSTEM_NAME,
    });

    expect(result.team.success).toBe(false);
    expect(result.team.errors).toHaveLength(1);
    expect(result.team.errors[0].message).toContain('Could not resolve an era');
    expect(result.era).toBeUndefined();
    expect(rosterImport.importRoster).not.toHaveBeenCalled();
  });

  it('catches an unexpected exception from a collaborator instead of throwing, reporting one error naming the roster id', async () => {
    rosterFetch.fetchRoster.mockResolvedValue(FETCHED);
    eraResolution.resolveEra.mockResolvedValue('Fourth era');
    rosterImport.importRoster.mockRejectedValue(new Error('db down'));

    const result = await service.importTeam({
      rosterId: '163386',
      externalSystemName: EXTERNAL_SYSTEM_NAME,
    });

    expect(result.team.success).toBe(false);
    expect(result.team.errors).toHaveLength(1);
    expect(result.team.errors[0]).toEqual({
      item: { rosterId: '163386' },
      message: 'Unexpected error importing team 163386: db down',
    });
    expect(result.players.success).toBe(true);
    expect(result.players.imported).toBe(0);
    expect(result.era).toBeUndefined();
    expect(result).toHaveProperty('teamEra', undefined);
  });

  it("passes a match's embedded players through to the roster import", async () => {
    stubHappyPath();
    const departed: TpRosterPlayer = {
      id: 5009,
      name: 'Grim',
      number: 9,
      lineUpMasterId: 77,
      rosterId: '163386',
      fallbackPositionName: 'Lineman',
      isBigGuy: false,
      totalStarPlayerPoints: 4,
    };

    await service.importTeam({
      rosterId: '163386',
      externalSystemName: EXTERNAL_SYSTEM_NAME,
      matchEmbeddedPlayers: [departed],
    });

    expect(rosterImport.importRoster).toHaveBeenCalledWith({
      roster: ROSTER,
      era: 'Fourth era',
      externalSystemName: EXTERNAL_SYSTEM_NAME,
      matchEmbeddedPlayers: [departed],
      rawContent: CONTENT,
      confirmNewAdvancements: true,
    });
  });

  it("passes the fetched raw roster JSON to the roster import so its players' skills are synced", async () => {
    stubHappyPath();

    await service.importTeam({
      rosterId: '163386',
      externalSystemName: EXTERNAL_SYSTEM_NAME,
    });

    expect(rosterImport.importRoster).toHaveBeenCalledWith(
      expect.objectContaining({ rawContent: CONTENT }),
    );
  });

  it('reports no era when the roster import did not import the team', async () => {
    rosterFetch.fetchRoster.mockResolvedValue(FETCHED);
    eraResolution.resolveEra.mockResolvedValue('Fourth era');
    rosterImport.importRoster.mockResolvedValue({
      team: {
        success: false,
        imported: 0,
        errors: [{ item: 1, message: 'no coach' }],
      },
      players: { success: true, imported: 0, errors: [] },
      teamEras: [],
      teamEra: undefined,
      importedPlayers: [],
    });

    const result = await service.importTeam({
      rosterId: '163386',
      externalSystemName: EXTERNAL_SYSTEM_NAME,
    });

    expect(result.era).toBeUndefined();
    expect(result).toHaveProperty('teamEra', undefined);
    expect(result.team.success).toBe(false);
  });

  it("returns the imported players' SPP facts, built from the roster and the roster import", async () => {
    stubHappyPath();
    const importedPlayers = [
      { lineUpId: 5001, playerId: 9, created: true, reportedSppTotal: 12 },
    ];
    rosterImport.importRoster.mockResolvedValue({
      team: TEAM_RESULT,
      players: PLAYERS_RESULT,
      teamEras: [],
      teamEra: TEAM_ERA,
      importedPlayers,
    });
    const facts: TpLivePlayerSppFacts[] = [
      { playerId: 9, reportedSppTotal: 12 },
    ];
    sppFacts.collect.mockReturnValue(facts);

    const result = await service.importTeam({
      rosterId: '163386',
      externalSystemName: EXTERNAL_SYSTEM_NAME,
    });

    expect(sppFacts.collect).toHaveBeenCalledWith({
      roster: ROSTER,
      importedPlayers,
    });
    expect(result.sppPlayers).toBe(facts);
  });

  it('returns no SPP facts when the team could not be fetched', async () => {
    rosterFetch.fetchRoster.mockResolvedValue(undefined);

    const result = await service.importTeam({
      rosterId: '163386',
      externalSystemName: EXTERNAL_SYSTEM_NAME,
    });

    expect(result.sppPlayers).toEqual([]);
    expect(sppFacts.collect).not.toHaveBeenCalled();
  });

  it('stops at a TP block instead of reporting it', async () => {
    const blocked = new TpBlockedError(new Date('2026-09-29T12:05:00Z'));
    rosterFetch.fetchRoster.mockRejectedValue(blocked);

    await expect(
      service.importTeam({
        rosterId: '163386',
        externalSystemName: EXTERNAL_SYSTEM_NAME,
      }),
    ).rejects.toBe(blocked);
    expect(rosterImport.importRoster).not.toHaveBeenCalled();
  });
});

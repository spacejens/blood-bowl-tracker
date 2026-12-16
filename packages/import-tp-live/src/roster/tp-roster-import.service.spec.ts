import {
  ImportResultService,
  UpsertRecorderService,
} from '@blood-bowl-tracker/import-shared';
import { RosterParserService } from '@blood-bowl-tracker/parse-tp';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { TpJourneymanService } from './players/tp-journeyman.service';
import { TpMercenaryRaceErasSyncService } from './players/tp-mercenary-race-eras-sync.service';
import { TpRosterPlayerSkillsService } from './players/tp-roster-player-skills.service';
import { TpRosterPlayersImportService } from './players/tp-roster-players-import.service';
import { TpTeamUpsertService } from './team/tp-team-upsert.service';
import {
  ERA_ID,
  rosterContext,
  rosterPlayer,
  tpRoster,
} from './tp-roster.test-helpers';
import { TpRosterContextService } from './tp-roster-context.service';
import { TpRosterImportService } from './tp-roster-import.service';

const nothing = { success: true, imported: 0, errors: [] };
const RAW = { raw: 'roster' };
const INCREASES = new Map([[700, { MA: 1, ST: 0, AG: 0, PA: 0, AV: 0 }]]);
const LONER_MASTER_IDS = new Set([60]);
const JOURNEYMAN_PLAYER_IDS = new Set([700]);

describe('TpRosterImportService', () => {
  let service: TpRosterImportService;
  let parser: MockProxy<RosterParserService>;
  let context: MockProxy<TpRosterContextService>;
  let teamUpsert: MockProxy<TpTeamUpsertService>;
  let playersImport: MockProxy<TpRosterPlayersImportService>;
  let playerSkills: MockProxy<TpRosterPlayerSkillsService>;
  let mercenaryRaceEras: MockProxy<TpMercenaryRaceErasSyncService>;
  let journeymen: MockProxy<TpJourneymanService>;

  beforeEach(async () => {
    parser = mock<RosterParserService>();
    context = mock<TpRosterContextService>();
    teamUpsert = mock<TpTeamUpsertService>();
    playersImport = mock<TpRosterPlayersImportService>();
    playerSkills = mock<TpRosterPlayerSkillsService>();
    playerSkills.syncPlayerSkills.mockResolvedValue(0);
    mercenaryRaceEras = mock<TpMercenaryRaceErasSyncService>();
    mercenaryRaceEras.sync.mockResolvedValue(undefined);
    journeymen = mock<TpJourneymanService>();
    journeymen.lonerMasterIds.mockReturnValue(LONER_MASTER_IDS);
    context.resolve.mockResolvedValue(rosterContext());
    teamUpsert.upsertTeam.mockResolvedValue([
      { id: 30, eraId: 39 },
      { id: 31, eraId: ERA_ID },
    ]);
    playersImport.importPlayers.mockResolvedValue({
      imported: 1,
      importedPlayers: [
        { lineUpId: 5001, playerId: 700, created: true, reportedSppTotal: 12 },
      ],
      mercenaryPositionIds: [],
      increasesByPlayerId: INCREASES,
      journeymanPlayerIds: JOURNEYMAN_PLAYER_IDS,
    });
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpRosterImportService,
        ImportResultService,
        UpsertRecorderService,
        { provide: RosterParserService, useValue: parser },
        { provide: TpRosterContextService, useValue: context },
        { provide: TpTeamUpsertService, useValue: teamUpsert },
        { provide: TpRosterPlayersImportService, useValue: playersImport },
        { provide: TpRosterPlayerSkillsService, useValue: playerSkills },
        {
          provide: TpMercenaryRaceErasSyncService,
          useValue: mercenaryRaceEras,
        },
        { provide: TpJourneymanService, useValue: journeymen },
      ],
    }).compile();
    service = moduleRef.get(TpRosterImportService);
  });

  const importRoster = () =>
    service.importRoster({
      roster: tpRoster(),
      era: 'Fourth era',
      externalSystemName: 'TP',
    });

  it('upserts the team, then its players into the team era for the era', async () => {
    await expect(importRoster()).resolves.toEqual({
      team: { success: true, imported: 1, errors: [] },
      players: { success: true, imported: 1, errors: [] },
      teamEras: [
        { id: 30, eraId: 39 },
        { id: 31, eraId: ERA_ID },
      ],
      teamEra: { id: 31, eraId: ERA_ID },
      importedPlayers: [
        { lineUpId: 5001, playerId: 700, created: true, reportedSppTotal: 12 },
      ],
    });
    expect(context.resolve).toHaveBeenCalledWith(
      expect.objectContaining({ era: 'Fourth era', externalSystemName: 'TP' }),
    );
    expect(playersImport.importPlayers).toHaveBeenCalledWith(
      expect.objectContaining({ teamEraId: 31, matchEmbeddedPlayers: [] }),
    );
  });

  it('passes match-embedded players through to the players import', async () => {
    const departed = rosterPlayer({ id: 5009 });

    await service.importRoster({
      roster: tpRoster(),
      era: 'Fourth era',
      externalSystemName: 'TP',
      matchEmbeddedPlayers: [departed],
    });

    expect(playersImport.importPlayers).toHaveBeenCalledWith(
      expect.objectContaining({ matchEmbeddedPlayers: [departed] }),
    );
  });

  it('passes the defer flag through to the players import', async () => {
    await service.importRoster({
      roster: tpRoster(),
      era: 'Fourth era',
      externalSystemName: 'TP',
      deferSppTotal: true,
    });

    expect(playersImport.importPlayers).toHaveBeenCalledWith(
      expect.objectContaining({ deferSppTotal: true }),
    );
  });

  it('imports nothing when the context cannot be resolved, reporting its errors on the team', async () => {
    context.resolve.mockImplementation(({ errors }) => {
      errors.push({ item: 'era', message: 'Unknown era' });
      return Promise.resolve(undefined);
    });

    const result = await importRoster();

    expect(result).toEqual({
      team: {
        success: false,
        imported: 0,
        errors: [{ item: 'era', message: 'Unknown era' }],
      },
      players: nothing,
      teamEras: [],
      teamEra: undefined,
      importedPlayers: [],
    });
    expect(result).toHaveProperty('teamEra', undefined);
    expect(teamUpsert.upsertTeam).not.toHaveBeenCalled();
    expect(mercenaryRaceEras.sync).not.toHaveBeenCalled();
  });

  it('skips the players when the team itself was not imported', async () => {
    teamUpsert.upsertTeam.mockResolvedValue(undefined);

    const result = await importRoster();

    expect(result.team.imported).toBe(0);
    expect(result.players).toEqual(nothing);
    expect(result).toHaveProperty('teamEra', undefined);
    expect(playersImport.importPlayers).not.toHaveBeenCalled();
    expect(mercenaryRaceEras.sync).not.toHaveBeenCalled();
  });

  it("syncs the race/era availability of the roster's mercenary hires after its players", async () => {
    playersImport.importPlayers.mockResolvedValue({
      imported: 1,
      importedPlayers: [],
      mercenaryPositionIds: [55, 56],
      increasesByPlayerId: new Map(),
      journeymanPlayerIds: new Set(),
    });

    await importRoster();

    expect(mercenaryRaceEras.sync).toHaveBeenCalledWith({
      positionIds: [55, 56],
      teamRaceCode: tpRoster().teamRaceCode,
      context: rosterContext(),
      errors: [],
    });
  });

  it('reports a mercenary availability error on the players result', async () => {
    mercenaryRaceEras.sync.mockImplementation(({ errors }) => {
      errors.push({ item: 55, message: 'rejected pair' });
      return Promise.resolve();
    });

    const result = await importRoster();

    expect(result.players).toEqual({
      success: false,
      imported: 1,
      errors: [{ item: 55, message: 'rejected pair' }],
    });
  });

  it('parses raw roster content before importing it', async () => {
    parser.parse.mockReturnValue(tpRoster());

    await service.importRawRoster({
      content: { raw: true },
      era: 'Fourth era',
      externalSystemName: 'TP',
    });

    expect(parser.parse).toHaveBeenCalledWith({ raw: true });
    expect(teamUpsert.upsertTeam).toHaveBeenCalled();
  });

  it("passes the raw roster's legacyTpId on to the team upsert", async () => {
    parser.parse.mockReturnValue(tpRoster());

    await service.importRawRoster({
      content: { raw: true },
      era: 'Fourth era',
      externalSystemName: 'TP',
      legacyTpId: '220540',
    });

    expect(teamUpsert.upsertTeam).toHaveBeenCalledWith(
      expect.objectContaining({ legacyTpId: '220540' }),
    );
  });

  it("passes the raw roster's aliasTpIds on to the team upsert", async () => {
    parser.parse.mockReturnValue(tpRoster());

    await service.importRawRoster({
      content: { raw: true },
      era: 'Fourth era',
      externalSystemName: 'TP',
      aliasTpIds: ['bdc37d92-e867-4968-b3aa-ced1ff984414'],
    });

    expect(teamUpsert.upsertTeam).toHaveBeenCalledWith(
      expect.objectContaining({
        aliasTpIds: ['bdc37d92-e867-4968-b3aa-ced1ff984414'],
      }),
    );
  });

  it("passes the raw roster's eraAliasTpIds on to the team upsert", async () => {
    parser.parse.mockReturnValue(tpRoster());

    await service.importRawRoster({
      content: { raw: true },
      era: 'Fourth era',
      externalSystemName: 'TP',
      eraAliasTpIds: ['bdc37d92-e867-4968-b3aa-ced1ff984414'],
    });

    expect(teamUpsert.upsertTeam).toHaveBeenCalledWith(
      expect.objectContaining({
        eraAliasTpIds: ['bdc37d92-e867-4968-b3aa-ced1ff984414'],
      }),
    );
  });

  it('reports unparseable raw content as one team error and imports nothing', async () => {
    parser.parse.mockImplementation(() => {
      throw new Error('missing id');
    });

    const result = await service.importRawRoster({
      content: {},
      era: 'Fourth era',
      externalSystemName: 'TP',
    });

    expect(result.team).toEqual({
      success: false,
      imported: 0,
      errors: [
        {
          item: { era: 'Fourth era' },
          message: 'Could not parse TP roster: missing id',
        },
      ],
    });
    expect(context.resolve).not.toHaveBeenCalled();
    expect(playerSkills.syncPlayerSkills).not.toHaveBeenCalled();
  });

  it('skips the players when the returned team eras lack the context era', async () => {
    teamUpsert.upsertTeam.mockResolvedValue([{ id: 30, eraId: 39 }]);

    const result = await importRoster();

    expect(result.players).toEqual({
      success: false,
      imported: 0,
      errors: [
        {
          item: { rosterId: '163386', era: 'Fourth era' },
          message:
            'Skipped the players of roster 163386: could not resolve its team era for era "Fourth era"',
        },
      ],
    });
    expect(result).toHaveProperty('teamEra', undefined);
    expect(playersImport.importPlayers).not.toHaveBeenCalled();
  });

  const importWithRaw = () =>
    service.importRoster({
      roster: tpRoster(),
      era: 'Fourth era',
      externalSystemName: 'TP',
      rawContent: RAW,
    });

  it("syncs the players' skills from the raw roster once the players are imported", async () => {
    await importWithRaw();

    expect(playerSkills.syncPlayerSkills).toHaveBeenCalledWith({
      roster: tpRoster(),
      content: RAW,
      importedPlayers: [
        { lineUpId: 5001, playerId: 700, created: true, reportedSppTotal: 12 },
      ],
      increasesByPlayerId: INCREASES,
      confirmNewAdvancements: undefined,
      journeymen: {
        playerIds: JOURNEYMAN_PLAYER_IDS,
        lonerMasterIds: LONER_MASTER_IDS,
      },
      context: rosterContext(),
      errors: [],
    });
    expect(
      playersImport.importPlayers.mock.invocationCallOrder[0],
    ).toBeLessThan(playerSkills.syncPlayerSkills.mock.invocationCallOrder[0]);
  });

  it("reads Loner's skill masters from the raw roster for the players import and the skills sync", async () => {
    await importWithRaw();

    expect(journeymen.lonerMasterIds).toHaveBeenCalledWith(RAW);
    expect(playersImport.importPlayers).toHaveBeenCalledWith(
      expect.objectContaining({ lonerMasterIds: LONER_MASTER_IDS }),
    );
    expect(playerSkills.syncPlayerSkills).toHaveBeenCalledWith(
      expect.objectContaining({
        journeymen: {
          playerIds: JOURNEYMAN_PLAYER_IDS,
          lonerMasterIds: LONER_MASTER_IDS,
        },
      }),
    );
  });

  it("checks no roster entry's Loner without raw content", async () => {
    await importRoster();

    expect(journeymen.lonerMasterIds).not.toHaveBeenCalled();
    expect(playersImport.importPlayers).toHaveBeenCalledWith(
      expect.objectContaining({ lonerMasterIds: undefined }),
    );
  });

  it('passes confirmNewAdvancements through to the skills sync', async () => {
    await service.importRoster({
      roster: tpRoster(),
      era: 'Fourth era',
      externalSystemName: 'TP',
      rawContent: RAW,
      confirmNewAdvancements: true,
    });

    expect(playerSkills.syncPlayerSkills).toHaveBeenCalledWith(
      expect.objectContaining({ confirmNewAdvancements: true }),
    );
  });

  it('reports a skill gap on the players result without failing the team or the players', async () => {
    const gap = {
      item: { skillMasterId: 99 },
      message: 'Could not resolve TP skill 99',
    };
    playerSkills.syncPlayerSkills.mockImplementation(({ errors }) => {
      errors.push(gap);
      return Promise.resolve(0);
    });

    const result = await importWithRaw();

    expect(result.team).toEqual({ success: true, imported: 1, errors: [] });
    expect(result.players).toEqual({
      success: false,
      imported: 1,
      errors: [gap],
    });
  });

  it('syncs no skills when no raw content is given', async () => {
    await importRoster();

    expect(playerSkills.syncPlayerSkills).not.toHaveBeenCalled();
  });

  it('syncs the skills of a raw roster imported through tpRosters.import from that raw content', async () => {
    parser.parse.mockReturnValue(tpRoster());

    await service.importRawRoster({
      content: RAW,
      era: 'Fourth era',
      externalSystemName: 'TP',
    });

    expect(playersImport.importPlayers).toHaveBeenCalled();
    expect(playerSkills.syncPlayerSkills).toHaveBeenCalledWith(
      expect.objectContaining({ roster: tpRoster(), content: RAW }),
    );
  });

  it('syncs no skills when the team was not imported', async () => {
    teamUpsert.upsertTeam.mockResolvedValue(undefined);

    await importWithRaw();

    expect(playerSkills.syncPlayerSkills).not.toHaveBeenCalled();
  });

  it('syncs no skills when the team era for the era is missing', async () => {
    teamUpsert.upsertTeam.mockResolvedValue([{ id: 30, eraId: 39 }]);

    await importWithRaw();

    expect(playerSkills.syncPlayerSkills).not.toHaveBeenCalled();
  });
});

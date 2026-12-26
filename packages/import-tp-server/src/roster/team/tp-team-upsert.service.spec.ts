import type { ImportError } from '@blood-bowl-tracker/api-contract';
import {
  CoachesService,
  RacesService,
  TeamsService,
} from '@blood-bowl-tracker/game-data';
import {
  ImportResultService,
  NameExternalIdService,
  UpsertRecorderService,
} from '@blood-bowl-tracker/import-shared';
import type { TpRoster } from '@blood-bowl-tracker/parse-tp';
import { TpIdShapeService } from '@blood-bowl-tracker/parse-tp';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import {
  ERA_ID,
  NAME_SYSTEM_ID,
  rosterContext,
  TP_SYSTEM_ID,
  tpRoster,
} from '../tp-roster.test-helpers';
import { TpTeamUpsertService } from './tp-team-upsert.service';

type TeamUpsertResult = Awaited<ReturnType<TeamsService['upsert']>>;
type CoachUpsertResult = Awaited<ReturnType<CoachesService['upsert']>>;

/** For a team with no other TP ids than the ones its roster carries. */
const NO_OTHER_TP_IDS = {
  legacyTpId: undefined,
  aliasTpIds: undefined,
  eraAliasTpIds: undefined,
};

describe('TpTeamUpsertService', () => {
  let service: TpTeamUpsertService;
  let races: MockProxy<RacesService>;
  let coaches: MockProxy<CoachesService>;
  let teams: MockProxy<TeamsService>;
  let errors: ImportError[];

  beforeEach(async () => {
    races = mock<RacesService>();
    coaches = mock<CoachesService>();
    teams = mock<TeamsService>();
    errors = [];
    races.resolve.mockResolvedValue({ found: true, id: 7 });
    coaches.upsert.mockResolvedValue({
      coach: mock<CoachUpsertResult['coach']>({ id: 8 }),
      created: true,
    });
    // The eras array is assigned after mock() runs, not passed into its
    // initial partial: vitest-mock-extended recursively proxies every
    // nested object present at construction time (array elements included),
    // and later reading an unset property off such a proxy (as vitest's own
    // deep-equal does, e.g. via Symbol.toStringTag) silently mutates it with
    // a mock function — which then breaks a plain toEqual on these rows.
    // Assigning afterwards goes through the proxy's plain `set` trap instead.
    const team = mock<TeamUpsertResult['team']>({ id: 3 });
    team.eras = [
      { id: 30, eraId: 39 },
      { id: 31, eraId: ERA_ID },
    ];
    teams.upsert.mockResolvedValue({ team, created: true });
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpTeamUpsertService,
        ImportResultService,
        UpsertRecorderService,
        NameExternalIdService,
        // Pure and dependency-free (CLAUDE.md carve-out).
        TpIdShapeService,
        { provide: RacesService, useValue: races },
        { provide: CoachesService, useValue: coaches },
        { provide: TeamsService, useValue: teams },
      ],
    }).compile();
    service = moduleRef.get(TpTeamUpsertService);
  });

  const upsert = (rosterOverrides: Partial<TpRoster> = {}) =>
    service.upsertTeam({
      ...NO_OTHER_TP_IDS,
      roster: tpRoster(rosterOverrides),
      context: rosterContext(),
      errors,
    });

  it('upserts the team with resolved race, coach, its era and external ids', async () => {
    await upsert();

    expect(teams.upsert).toHaveBeenCalledWith({
      name: 'Da Boyz',
      raceId: 7,
      coachId: 8,
      eras: [ERA_ID],
      eraExternalIds: [
        { externalSystemId: TP_SYSTEM_ID, externalId: '163386' },
      ],
      externalIds: [
        { externalSystemId: TP_SYSTEM_ID, externalId: '163386' },
        { externalSystemId: NAME_SYSTEM_ID, externalId: 'Da Boyz' },
      ],
    });
  });

  it("adds the team's old numeric id as a second TP external id", async () => {
    await upsert({
      id: 'bdc37d92-e867-4968-b3aa-ced1ff984414',
      legacyId: '220540',
    });

    expect(teams.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        externalIds: [
          {
            externalSystemId: TP_SYSTEM_ID,
            externalId: 'bdc37d92-e867-4968-b3aa-ced1ff984414',
          },
          { externalSystemId: TP_SYSTEM_ID, externalId: '220540' },
          { externalSystemId: NAME_SYSTEM_ID, externalId: 'Da Boyz' },
        ],
      }),
    );
  });

  const UUID = 'bdc37d92-e867-4968-b3aa-ced1ff984414';
  const tpIdsSent = () =>
    defined(teams.upsert.mock.calls[0]?.[0])
      .externalIds.filter((row) => row.externalSystemId === TP_SYSTEM_ID)
      .map((row) => row.externalId);

  it("keys a UUID team by the given legacyTpId instead of its image file's old id", async () => {
    await service.upsertTeam({
      ...NO_OTHER_TP_IDS,
      roster: tpRoster({ id: UUID, legacyId: '200' }),
      context: rosterContext(),
      errors,
      legacyTpId: '100',
    });

    expect(tpIdsSent()).toEqual([UUID, '100']);
  });

  it('keys a UUID team by the given legacyTpId when its image file names no old id', async () => {
    await service.upsertTeam({
      ...NO_OTHER_TP_IDS,
      roster: tpRoster({ id: UUID }),
      context: rosterContext(),
      errors,
      legacyTpId: '220540',
    });

    expect(tpIdsSent()).toEqual([UUID, '220540']);
  });

  it('keys a UUID team by its UUID alone when no old id is known', async () => {
    await expect(upsert({ id: UUID })).resolves.toEqual([
      { id: 30, eraId: 39 },
      { id: 31, eraId: ERA_ID },
    ]);

    expect(teams.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        externalIds: [
          { externalSystemId: TP_SYSTEM_ID, externalId: UUID },
          { externalSystemId: NAME_SYSTEM_ID, externalId: 'Da Boyz' },
        ],
      }),
    );
    expect(errors).toEqual([]);
  });

  it('keys a numeric-id team by its own id alone even when a legacyTpId is given', async () => {
    await service.upsertTeam({
      ...NO_OTHER_TP_IDS,
      roster: tpRoster({ id: '163386', legacyId: '163999' }),
      context: rosterContext(),
      errors,
      legacyTpId: '100',
    });

    expect(tpIdsSent()).toEqual(['163386']);
  });

  it('keys a numeric-id team by its own id alone when its image file names another number', async () => {
    await upsert({ id: '163386', legacyId: '163999' });

    expect(teams.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        externalIds: [
          { externalSystemId: TP_SYSTEM_ID, externalId: '163386' },
          { externalSystemId: NAME_SYSTEM_ID, externalId: 'Da Boyz' },
        ],
      }),
    );
  });

  it("adds a numeric-id team's alias TP ids, once each", async () => {
    await service.upsertTeam({
      ...NO_OTHER_TP_IDS,
      roster: tpRoster({ id: '163386', legacyId: '163999' }),
      context: rosterContext(),
      errors,
      aliasTpIds: [UUID, '163386', UUID],
    });

    expect(tpIdsSent()).toEqual(['163386', UUID]);
  });

  it("adds a UUID team's alias TP ids after its old id, skipping ids already sent", async () => {
    const OTHER_UUID = 'f0000000-0000-4000-8000-000000000000';
    await service.upsertTeam({
      ...NO_OTHER_TP_IDS,
      roster: tpRoster({ id: UUID }),
      context: rosterContext(),
      errors,
      legacyTpId: '220540',
      aliasTpIds: ['220540', OTHER_UUID],
    });

    expect(tpIdsSent()).toEqual([UUID, '220540', OTHER_UUID]);
  });

  const eraTpIdsSent = () =>
    (defined(teams.upsert.mock.calls[0]?.[0]).eraExternalIds ?? []).map(
      (row) => [row.externalSystemId, row.externalId],
    );

  it("sends the roster's UUID and old numeric id as the team era's ids", async () => {
    await upsert({ id: UUID, legacyId: '220540' });

    expect(eraTpIdsSent()).toEqual([
      [TP_SYSTEM_ID, UUID],
      [TP_SYSTEM_ID, '220540'],
    ]);
  });

  it("sends the era alias TP ids as the team era's ids too", async () => {
    await service.upsertTeam({
      ...NO_OTHER_TP_IDS,
      roster: tpRoster({ id: UUID, legacyId: '220540' }),
      context: rosterContext(),
      errors,
      eraAliasTpIds: ['9f1c2a44-1111-4222-8333-444455556666'],
    });

    expect(eraTpIdsSent()).toEqual([
      [TP_SYSTEM_ID, UUID],
      [TP_SYSTEM_ID, '220540'],
      [TP_SYSTEM_ID, '9f1c2a44-1111-4222-8333-444455556666'],
    ]);
  });

  it("sends each TP id once as the team era's ids when an era alias repeats one", async () => {
    await service.upsertTeam({
      ...NO_OTHER_TP_IDS,
      roster: tpRoster({ id: UUID, legacyId: '220540' }),
      context: rosterContext(),
      errors,
      eraAliasTpIds: ['220540', UUID],
    });

    expect(eraTpIdsSent()).toEqual([
      [TP_SYSTEM_ID, UUID],
      [TP_SYSTEM_ID, '220540'],
    ]);
  });

  it("keeps a team-level alias out of the team era's ids but on the team", async () => {
    const OTHER_ERA_UUID = 'f0000000-0000-4000-8000-000000000000';
    await service.upsertTeam({
      ...NO_OTHER_TP_IDS,
      roster: tpRoster({ id: UUID, legacyId: '220540' }),
      context: rosterContext(),
      errors,
      aliasTpIds: [OTHER_ERA_UUID],
    });

    expect(eraTpIdsSent()).toEqual([
      [TP_SYSTEM_ID, UUID],
      [TP_SYSTEM_ID, '220540'],
    ]);
    expect(tpIdsSent()).toEqual([UUID, '220540', OTHER_ERA_UUID]);
  });

  it("never sends the Name external id as a team era's id", async () => {
    await upsert();

    expect(eraTpIdsSent().map(([systemId]) => systemId)).not.toContain(
      NAME_SYSTEM_ID,
    );
  });

  it('resolves the race by team race code', async () => {
    await upsert();

    expect(races.resolve).toHaveBeenCalledWith({
      externalSystemId: TP_SYSTEM_ID,
      externalId: 'orc',
    });
  });

  it("upserts the roster's coach by TP coach id and name", async () => {
    await upsert();

    expect(coaches.upsert).toHaveBeenCalledWith({
      name: 'Grimgor',
      externalIds: [
        { externalSystemId: TP_SYSTEM_ID, externalId: 'c-42' },
        { externalSystemId: NAME_SYSTEM_ID, externalId: 'Grimgor' },
      ],
    });
    expect(coaches.resolve).not.toHaveBeenCalled();
  });

  it("returns every team era the team now has, not only this call's", async () => {
    await expect(upsert()).resolves.toEqual([
      { id: 30, eraId: 39 },
      { id: 31, eraId: ERA_ID },
    ]);
    expect(errors).toEqual([]);
  });

  it('skips and records an error when the race cannot be resolved', async () => {
    races.resolve.mockResolvedValue({ found: false });

    await expect(upsert()).resolves.toBeUndefined();
    expect(teams.upsert).not.toHaveBeenCalled();
    expect(errors).toEqual([
      {
        item: { team: '163386', teamRaceCode: 'orc' },
        message:
          'Failed to import team "Da Boyz": could not resolve race for code "orc"',
      },
    ]);
  });

  it('creates a coach not previously known and imports the team under it', async () => {
    coaches.upsert.mockResolvedValue({
      coach: mock<CoachUpsertResult['coach']>({ id: 99 }),
      created: true,
    });

    await expect(upsert()).resolves.toBeDefined();
    expect(teams.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ coachId: 99 }),
    );
    expect(errors).toEqual([]);
  });

  it("refreshes an already-known coach's name from the roster and imports the team", async () => {
    coaches.upsert.mockResolvedValue({
      coach: mock<CoachUpsertResult['coach']>({ id: 8 }),
      created: false,
    });

    await upsert();

    expect(coaches.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Grimgor' }),
    );
    expect(teams.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ coachId: 8 }),
    );
    expect(errors).toEqual([]);
  });

  it('omits the name and Name external id when the coach display name is blank', async () => {
    await upsert({ coachName: '' });

    expect(coaches.upsert).toHaveBeenCalledWith({
      externalIds: [{ externalSystemId: TP_SYSTEM_ID, externalId: 'c-42' }],
    });
    expect(teams.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ coachId: 8 }),
    );
    expect(errors).toEqual([]);
  });

  it('skips the team and records an error when the coach upsert fails', async () => {
    coaches.upsert.mockRejectedValue(new Error('coach conflict'));

    await expect(upsert()).resolves.toBeUndefined();
    expect(teams.upsert).not.toHaveBeenCalled();
    expect(errors).toEqual([
      {
        item: { team: '163386', coachTpId: 'c-42', coachName: 'Grimgor' },
        message:
          'Failed to import team "Da Boyz": could not import coach "Grimgor": coach conflict',
      },
    ]);
  });

  it('records the upsert failure naming the team', async () => {
    teams.upsert.mockRejectedValue(new Error('conflict'));

    await expect(upsert()).resolves.toBeUndefined();
    expect(errors).toHaveLength(1);
    expect(errors[0]?.message).toBe(
      'Failed to import team "Da Boyz": conflict',
    );
  });
});

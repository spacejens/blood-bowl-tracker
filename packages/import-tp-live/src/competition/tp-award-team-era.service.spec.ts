import type { TpCompetitionAward } from '@blood-bowl-tracker/api-contract';
import { TeamsService } from '@blood-bowl-tracker/game-data';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { TpAwardTeamEraService } from './tp-award-team-era.service';
import type { UpsertedTpCompetition } from './tp-competition-upsert.service';

const UUID = 'bdc37d92-e867-4968-b3aa-ced1ff984414';
const competition: UpsertedTpCompetition = {
  tpSystemId: 1,
  competitionId: 12,
  competitionTpId: 18442,
  eraId: 40,
  competitionGroupId: 3,
  created: false,
};
function award(overrides: Partial<TpCompetitionAward>): TpCompetitionAward {
  return { id: 1, awardType: 1, rosterId: UUID, ...overrides };
}

describe('TpAwardTeamEraService', () => {
  let service: TpAwardTeamEraService;
  let teams: MockProxy<TeamsService>;

  beforeEach(async () => {
    teams = mock<TeamsService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpAwardTeamEraService,
        { provide: TeamsService, useValue: teams },
      ],
    }).compile();
    service = moduleRef.get(TpAwardTeamEraService);
  });

  it("uses the participant linked under the award's roster id", async () => {
    await expect(
      service.teamEraIdFor({
        award: award({}),
        competition,
        teamEraIdsByRosterId: new Map([[UUID, 31]]),
      }),
    ).resolves.toBe(31);
    expect(teams.resolve).not.toHaveBeenCalled();
  });

  it('uses the participant linked under the fallback id', async () => {
    await expect(
      service.teamEraIdFor({
        award: award({ rosterId: '220540', fallbackRosterId: UUID }),
        competition,
        teamEraIdsByRosterId: new Map([[UUID, 31]]),
      }),
    ).resolves.toBe(31);
  });

  it('resolves the team by its old id when it is linked under its UUID', async () => {
    teams.resolve.mockResolvedValueOnce({ found: true, id: 500 });
    teams.findTeamEraId.mockResolvedValue(31);

    await expect(
      service.teamEraIdFor({
        award: award({ rosterId: '220540' }),
        competition,
        teamEraIdsByRosterId: new Map([[UUID, 31]]),
      }),
    ).resolves.toBe(31);
    expect(teams.resolve).toHaveBeenCalledWith({
      externalSystemId: 1,
      externalId: '220540',
    });
    expect(teams.findTeamEraId).toHaveBeenCalledWith(500, 40);
  });

  it('refuses a resolved team that is not a linked participant', async () => {
    teams.resolve.mockResolvedValue({ found: true, id: 500 });
    teams.findTeamEraId.mockResolvedValue(99);

    await expect(
      service.teamEraIdFor({
        award: award({ rosterId: '220540', fallbackRosterId: '1' }),
        competition,
        teamEraIdsByRosterId: new Map([[UUID, 31]]),
      }),
    ).resolves.toBeUndefined();
  });

  it('is undefined when no id resolves to a team', async () => {
    teams.resolve.mockResolvedValue({ found: false });

    await expect(
      service.teamEraIdFor({
        award: award({ rosterId: '220540' }),
        competition,
        teamEraIdsByRosterId: new Map(),
      }),
    ).resolves.toBeUndefined();
  });

  it('prefers the roster id when both ids name different linked participants', async () => {
    await expect(
      service.teamEraIdFor({
        award: award({ rosterId: '220540', fallbackRosterId: UUID }),
        competition,
        teamEraIdsByRosterId: new Map([
          [UUID, 31],
          ['220540', 32],
        ]),
      }),
    ).resolves.toBe(32);
  });

  it('resolves the fallback id when the roster id names no team', async () => {
    teams.resolve
      .mockResolvedValueOnce({ found: false })
      .mockResolvedValueOnce({ found: true, id: 500 });
    teams.findTeamEraId.mockResolvedValue(31);

    await expect(
      service.teamEraIdFor({
        award: award({ rosterId: '220540', fallbackRosterId: '220541' }),
        competition,
        teamEraIdsByRosterId: new Map([[UUID, 31]]),
      }),
    ).resolves.toBe(31);
    expect(teams.resolve).toHaveBeenNthCalledWith(1, {
      externalSystemId: 1,
      externalId: '220540',
    });
    expect(teams.resolve).toHaveBeenNthCalledWith(2, {
      externalSystemId: 1,
      externalId: '220541',
    });
    expect(teams.findTeamEraId).toHaveBeenCalledTimes(1);
    expect(teams.findTeamEraId).toHaveBeenCalledWith(500, 40);
  });

  it('resolves the fallback id when the roster id names a team with no era in the competition', async () => {
    teams.resolve
      .mockResolvedValueOnce({ found: true, id: 400 })
      .mockResolvedValueOnce({ found: true, id: 500 });
    teams.findTeamEraId
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(31);

    await expect(
      service.teamEraIdFor({
        award: award({ rosterId: '220540', fallbackRosterId: '220541' }),
        competition,
        teamEraIdsByRosterId: new Map([[UUID, 31]]),
      }),
    ).resolves.toBe(31);
    expect(teams.findTeamEraId).toHaveBeenNthCalledWith(1, 400, 40);
    expect(teams.findTeamEraId).toHaveBeenNthCalledWith(2, 500, 40);
  });
});

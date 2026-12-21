import type { FillIncompletePlayer } from '@blood-bowl-tracker/api-contract';
import {
  CharacteristicFormatMismatchError,
  IncompletePlayerFillError,
  PlayerFillReductionsRecordService,
  PlayerFillService,
  PlayerLastingInjuryBackfillService,
  PlayerSkillsService,
  PlayersService,
  SppAdjustmentsService,
  SyncBatchValidationError,
} from '@blood-bowl-tracker/game-data';
import { Test } from '@nestjs/testing';
import { call } from '@orpc/server';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { PlayerRoutesService } from './player-routes.service';
import { PlayerSkillsSyncRouterService } from './player-skills-sync-router.service';
import { UpsertHandlerService } from './upsert-handler.service';

const fill: FillIncompletePlayer = {
  playerId: 9,
  status: 'active',
  characteristics: { move: 6, strength: 3, agility: 3, passing: 4, armour: 9 },
  sppTotal: 8,
  unspentSpp: 2,
  startingSkills: [],
  advancements: [],
};

describe('PlayerRoutesService', () => {
  let service: PlayerRoutesService;
  let sppAdjustments: MockProxy<SppAdjustmentsService>;
  let lastingInjuryBackfill: MockProxy<PlayerLastingInjuryBackfillService>;
  let playerFill: MockProxy<PlayerFillService>;
  let reductionsRecord: MockProxy<PlayerFillReductionsRecordService>;
  let players: MockProxy<PlayersService>;
  let playerSkills: MockProxy<PlayerSkillsService>;
  let playerSkillsSyncRouter: MockProxy<PlayerSkillsSyncRouterService>;

  beforeEach(async () => {
    sppAdjustments = mock<SppAdjustmentsService>();
    lastingInjuryBackfill = mock<PlayerLastingInjuryBackfillService>();
    playerFill = mock<PlayerFillService>();
    reductionsRecord = mock<PlayerFillReductionsRecordService>();
    players = mock<PlayersService>();
    playerSkills = mock<PlayerSkillsService>();
    playerSkillsSyncRouter = mock<PlayerSkillsSyncRouterService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        PlayerRoutesService,
        // Pure, dependency-free exception classification (CLAUDE.md carve-out).
        UpsertHandlerService,
        { provide: SppAdjustmentsService, useValue: sppAdjustments },
        {
          provide: PlayerLastingInjuryBackfillService,
          useValue: lastingInjuryBackfill,
        },
        { provide: PlayerFillService, useValue: playerFill },
        {
          provide: PlayerFillReductionsRecordService,
          useValue: reductionsRecord,
        },
        { provide: PlayersService, useValue: players },
        { provide: PlayerSkillsService, useValue: playerSkills },
        {
          provide: PlayerSkillsSyncRouterService,
          useValue: playerSkillsSyncRouter,
        },
      ],
    }).compile();
    service = moduleRef.get(PlayerRoutesService);
  });

  it('routes scraped SPP adjustments to the SPP adjustments service', async () => {
    sppAdjustments.syncScrapedAdjustments.mockResolvedValue({
      updatedPlayerIds: [1],
    });
    const input = { players: [{ playerId: 1, scrapedTotal: 16 }] };

    await expect(
      call(service.playerSppAdjustment().syncScrapedSppAdjustments, input),
    ).resolves.toEqual({ updatedPlayerIds: [1] });
    expect(sppAdjustments.syncScrapedAdjustments).toHaveBeenCalledWith(input);
  });

  it('routes reported SPP adjustments to the SPP adjustments service', async () => {
    sppAdjustments.syncReportedAdjustments.mockResolvedValue({
      updatedPlayerIds: [3],
    });
    const input = { players: [{ playerId: 3 }] };

    await expect(
      call(service.playerSppAdjustment().syncReportedSppAdjustments, input),
    ).resolves.toEqual({ updatedPlayerIds: [3] });
    expect(sppAdjustments.syncReportedAdjustments).toHaveBeenCalledWith(input);
  });

  it('routes the lasting-injury backfill to its service', async () => {
    lastingInjuryBackfill.syncLastingInjuryHistory.mockResolvedValue({
      backfilledPlayerIds: [7],
    });

    await expect(
      call(service.playerSppAdjustment().syncLastingInjuryHistory, {
        playerIds: [7],
      }),
    ).resolves.toEqual({ backfilledPlayerIds: [7] });
    expect(lastingInjuryBackfill.syncLastingInjuryHistory).toHaveBeenCalledWith(
      { playerIds: [7] },
    );
  });

  it('fills an incomplete player and reports a refusal as BAD_REQUEST', async () => {
    playerFill.fill.mockResolvedValueOnce({ playerId: 9, outcome: 'filled' });
    await expect(
      call(service.playerFill().fillIncomplete, fill),
    ).resolves.toEqual({ playerId: 9, outcome: 'filled' });
    expect(playerFill.fill).toHaveBeenCalledWith(fill);

    playerFill.fill.mockRejectedValueOnce(
      new IncompletePlayerFillError('Player 9 is a star player'),
    );
    await expect(
      call(service.playerFill().fillIncomplete, fill),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'Player 9 is a star player',
    });
  });

  it('records lasting reductions through the service', async () => {
    reductionsRecord.record.mockResolvedValue({
      playerId: 9,
      outcome: 'recorded',
    });

    await expect(
      call(service.playerFill().recordLastingReductions, { playerId: 9 }),
    ).resolves.toEqual({ playerId: 9, outcome: 'recorded' });
    expect(reductionsRecord.record).toHaveBeenCalledWith({ playerId: 9 });
  });

  it('looks players up in a batch through PlayersService', async () => {
    const refs = [{ externalSystemId: 1, externalId: '4482' }];
    players.lookupBatch.mockResolvedValue([
      { found: true, id: 7, teamEraId: 40, eraId: 3 },
    ]);

    await expect(
      call(service.playerLookupBatch().lookupBatch, refs),
    ).resolves.toEqual([{ found: true, id: 7, teamEraId: 40, eraId: 3 }]);
    expect(players.lookupBatch).toHaveBeenCalledWith(refs);
  });

  it('syncs player skills through the sync router', async () => {
    playerSkillsSyncRouter.sync.mockResolvedValue({ playerSkillIds: [51] });
    const input = {
      entries: [{ playerId: 1, skillId: 7, source: 'starting' as const }],
    };

    await expect(call(service.playerSkills().sync, input)).resolves.toEqual({
      playerSkillIds: [51],
    });
    expect(playerSkillsSyncRouter.sync).toHaveBeenCalledWith(input);
  });

  it("lists a player's skills under a rules set", async () => {
    playerSkills.listByPlayer.mockResolvedValue([]);

    await expect(
      call(service.playerSkills().list, { playerId: 1, rulesSetId: 3 }),
    ).resolves.toEqual([]);
    expect(playerSkills.listByPlayer).toHaveBeenCalledWith(1, 3);
  });

  it('reports a characteristic mismatch on recordLastingReductions as BAD_REQUEST', async () => {
    reductionsRecord.record.mockRejectedValue(
      new CharacteristicFormatMismatchError('No rules set allows this'),
    );

    await expect(
      call(service.playerFill().recordLastingReductions, { playerId: 9 }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'No rules set allows this',
    });
  });

  it('lets an unclassified fill failure propagate unchanged', async () => {
    const failure = new Error('db down');
    playerFill.fill.mockRejectedValue(failure);

    await expect(call(service.playerFill().fillIncomplete, fill)).rejects.toBe(
      failure,
    );
  });

  it('reports a rejected player-skills batch as BAD_REQUEST', async () => {
    playerSkillsSyncRouter.sync.mockRejectedValue(
      new SyncBatchValidationError('Skill 7 does not exist'),
    );

    await expect(
      call(service.playerSkills().sync, {
        entries: [{ playerId: 1, skillId: 7, source: 'starting' as const }],
      }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'Skill 7 does not exist',
    });
  });

  it('lets an unclassified player-skills failure propagate unchanged', async () => {
    const failure = new Error('db down');
    playerSkillsSyncRouter.sync.mockRejectedValue(failure);

    await expect(
      call(service.playerSkills().sync, { entries: [] }),
    ).rejects.toBe(failure);
  });
});

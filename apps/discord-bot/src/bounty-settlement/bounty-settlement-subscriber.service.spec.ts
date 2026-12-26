import {
  BountiesService,
  BountySettlementRulesService,
} from '@blood-bowl-tracker/game-data';
import {
  BountiesQueriesService,
  ErasQueriesService,
} from '@blood-bowl-tracker/game-data-queries';
import type { StoredGameEvent } from '@blood-bowl-tracker/game-events';
import { EraEndDateService } from '@blood-bowl-tracker/game-rules';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { BountySettlementAnnouncerService } from './bounty-settlement-announcer.service';
import { BountySettlementSubscriberService } from './bounty-settlement-subscriber.service';

const occurredAt = new Date('2026-12-11T06:00:00Z');

const eraEndInstant = new Date('2026-01-01T00:00:00.000Z');

describe('BountySettlementSubscriberService', () => {
  let service: BountySettlementSubscriberService;
  let bounties: MockProxy<BountiesService>;
  let bountiesQueries: MockProxy<BountiesQueriesService>;
  let announcer: MockProxy<BountySettlementAnnouncerService>;
  let erasQueries: MockProxy<ErasQueriesService>;

  beforeEach(async () => {
    bounties = mock<BountiesService>();
    bountiesQueries = mock<BountiesQueriesService>();
    announcer = mock<BountySettlementAnnouncerService>();
    erasQueries = mock<ErasQueriesService>();
    bounties.settleForPlayer.mockResolvedValue([]);
    announcer.announce.mockResolvedValue(undefined);
    const moduleRef = await Test.createTestingModule({
      providers: [
        BountySettlementSubscriberService,
        BountySettlementRulesService,
        EraEndDateService,
        { provide: BountiesService, useValue: bounties },
        { provide: BountiesQueriesService, useValue: bountiesQueries },
        { provide: BountySettlementAnnouncerService, useValue: announcer },
        { provide: ErasQueriesService, useValue: erasQueries },
      ],
    }).compile();
    service = moduleRef.get(BountySettlementSubscriberService);
  });

  const stubEra = () =>
    erasQueries.findById.mockResolvedValue({
      id: 5,
      name: 'Third era',
      startDate: '2023-06-15',
      endDate: '2025-12-31',
    });

  it('subscribes to the events that settle bounties', () => {
    expect(service.name).toBe('bounty-settlement');
    expect(service.eventTypes).toEqual([
      'player_status_changed',
      'player_killed',
      'era_ended',
    ]);
  });

  it('settles a kill with its claim and announces it', async () => {
    await service.handle({
      id: 1,
      origin: 'tp-live',
      occurredAt,
      type: 'player_killed',
      payload: {
        playerId: 4,
        matchId: 9,
        killerPlayerId: 6,
        killerTeamEraId: 12,
      },
    });

    expect(bounties.settleForPlayer.mock.calls).toEqual([
      [
        {
          playerId: 4,
          from: ['active', 'killed', 'escaped_retired', 'escaped_era_ended'],
          outcome: 'claimed',
          claim: { teamEraId: 12, playerId: 6, matchId: 9 },
          settledAt: occurredAt,
        },
      ],
    ]);
    expect(announcer.announce.mock.calls).toEqual([
      [
        {
          playerId: 4,
          settledAt: occurredAt,
          silent: false,
        },
      ],
    ]);
  });

  it('plans the settlement of a killed player to accept bounties that escaped when the era ended', async () => {
    const eraEndedAt = new Date('2026-01-01T00:00:00.000Z');
    stubEra();
    bountiesQueries.findPlayerIdsToSettleInEra.mockResolvedValue([4]);
    await service.handle({
      id: 8,
      origin: 'clock',
      occurredAt: eraEndedAt,
      type: 'era_ended',
      payload: { eraId: 5 },
    });

    await service.handle({
      id: 9,
      origin: 'tp-live',
      occurredAt,
      type: 'player_killed',
      payload: { playerId: 4, matchId: 9, killerTeamEraId: 12 },
    });

    const [escaped, claimed] = bounties.settleForPlayer.mock.calls.map(
      ([request]) => request,
    );
    expect(escaped?.outcome).toBe('escaped_era_ended');
    expect(claimed?.outcome).toBe('claimed');
    expect(claimed?.from).toContain(defined(escaped).outcome);
    expect(announcer.announce.mock.calls).toEqual([
      [{ playerId: 4, settledAt: eraEndedAt, silent: false }],
      [{ playerId: 4, settledAt: occurredAt, silent: false }],
    ]);
  });

  it('announces a settlement from a BBL import silently', async () => {
    await service.handle({
      id: 2,
      origin: 'bbl-import',
      occurredAt,
      type: 'player_status_changed',
      payload: { playerId: 4, from: 'active', to: 'retired' },
    });

    expect(bounties.settleForPlayer.mock.calls).toEqual([
      [
        {
          playerId: 4,
          from: ['active'],
          outcome: 'escaped_retired',
          claim: undefined,
          settledAt: occurredAt,
        },
      ],
    ]);
    expect(announcer.announce.mock.calls).toEqual([
      [
        {
          playerId: 4,
          settledAt: occurredAt,
          silent: true,
        },
      ],
    ]);
  });

  it('settles every player to settle in an ended era before announcing them, in order', async () => {
    stubEra();
    bountiesQueries.findPlayerIdsToSettleInEra.mockResolvedValue([4, 7]);
    const calls: string[] = [];
    bounties.settleForPlayer.mockImplementation(({ playerId }) => {
      calls.push(`settle ${playerId}`);
      return Promise.resolve([]);
    });
    announcer.announce.mockImplementation(({ playerId }) => {
      calls.push(`announce ${playerId}`);
      return Promise.resolve();
    });

    await service.handle({
      id: 3,
      origin: 'clock',
      occurredAt,
      type: 'era_ended',
      payload: { eraId: 5 },
    });

    expect(bountiesQueries.findPlayerIdsToSettleInEra.mock.calls).toEqual([
      [{ eraId: 5, settledAt: eraEndInstant }],
    ]);
    expect(calls).toEqual(['settle 4', 'settle 7', 'announce 4', 'announce 7']);
    expect(bounties.settleForPlayer).toHaveBeenCalledWith({
      playerId: 7,
      from: ['active'],
      outcome: 'escaped_era_ended',
      claim: undefined,
      settledAt: eraEndInstant,
    });
    expect(announcer.announce).toHaveBeenCalledWith({
      playerId: 7,
      settledAt: eraEndInstant,
      silent: false,
    });
  });

  it('settles an ended era at its occurredAt when the era cannot be found', async () => {
    erasQueries.findById.mockResolvedValue(undefined);
    bountiesQueries.findPlayerIdsToSettleInEra.mockResolvedValue([]);

    await service.handle({
      id: 1,
      origin: 'clock',
      occurredAt,
      type: 'era_ended',
      payload: { eraId: 5 },
    });

    expect(bountiesQueries.findPlayerIdsToSettleInEra).toHaveBeenCalledWith({
      eraId: 5,
      settledAt: occurredAt,
    });
  });

  it('settles a death at the event occurredAt without looking up an era', async () => {
    await service.handle({
      id: 1,
      origin: 'tp-live',
      occurredAt,
      type: 'player_killed',
      payload: {
        playerId: 4,
        matchId: 9,
        killerPlayerId: 6,
        killerTeamEraId: 12,
      },
    });

    expect(erasQueries.findById).not.toHaveBeenCalled();
    expect(bounties.settleForPlayer).toHaveBeenCalledWith(
      expect.objectContaining({ settledAt: occurredAt }),
    );
  });

  it('settles and announces nothing when an ended era has no player to settle', async () => {
    bountiesQueries.findPlayerIdsToSettleInEra.mockResolvedValue([]);

    await service.handle({
      id: 3,
      origin: 'clock',
      occurredAt,
      type: 'era_ended',
      payload: { eraId: 5 },
    });

    expect(bounties.settleForPlayer).not.toHaveBeenCalled();
    expect(announcer.announce).not.toHaveBeenCalled();
  });

  it('touches nothing for an event the rules ignore', async () => {
    await service.handle({
      id: 4,
      origin: 'tp-live',
      occurredAt,
      type: 'player_status_changed',
      payload: { playerId: 4, from: 'retired', to: 'active' },
    });

    expect(bountiesQueries.findPlayerIdsToSettleInEra).not.toHaveBeenCalled();
    expect(bounties.settleForPlayer).not.toHaveBeenCalled();
    expect(announcer.announce).not.toHaveBeenCalled();
  });

  describe('failures', () => {
    const killed: StoredGameEvent = {
      id: 5,
      origin: 'tp-live',
      occurredAt,
      type: 'player_killed',
      payload: { playerId: 4, matchId: 9 },
    };

    it('rejects without announcing when settling fails', async () => {
      const failure = new Error('settle failed');
      bounties.settleForPlayer.mockRejectedValue(failure);

      await expect(service.handle(killed)).rejects.toBe(failure);
      expect(announcer.announce).not.toHaveBeenCalled();
    });

    it('rejects when announcing fails', async () => {
      const failure = new Error('announce failed');
      announcer.announce.mockRejectedValue(failure);

      await expect(service.handle(killed)).rejects.toBe(failure);
    });

    describe('in an ended era', () => {
      const eraEnded: StoredGameEvent = {
        id: 7,
        origin: 'clock',
        occurredAt,
        type: 'era_ended',
        payload: { eraId: 5 },
      };
      let calls: string[];

      beforeEach(() => {
        calls = [];
        bountiesQueries.findPlayerIdsToSettleInEra.mockResolvedValue([1, 2, 3]);
        bounties.settleForPlayer.mockImplementation(({ playerId }) => {
          calls.push(`settle ${playerId}`);
          return Promise.resolve([]);
        });
      });

      it('still settles every player when announcing the first one fails', async () => {
        const failure = new Error('announce failed');
        announcer.announce.mockImplementation(({ playerId }) => {
          calls.push(`announce ${playerId}`);
          return Promise.reject(failure);
        });

        await expect(service.handle(eraEnded)).rejects.toBe(failure);
        expect(calls).toEqual([
          'settle 1',
          'settle 2',
          'settle 3',
          'announce 1',
        ]);
      });

      it('announces nobody when settling a player fails', async () => {
        const failure = new Error('settle failed');
        bounties.settleForPlayer.mockImplementation(({ playerId }) => {
          calls.push(`settle ${playerId}`);
          return playerId === 2 ? Promise.reject(failure) : Promise.resolve([]);
        });

        await expect(service.handle(eraEnded)).rejects.toBe(failure);
        expect(calls).toEqual(['settle 1', 'settle 2']);
        expect(announcer.announce).not.toHaveBeenCalled();
      });
    });

    it('announces again a player of an ended era settled before a failed announcement', async () => {
      const eraEnded: StoredGameEvent = {
        id: 6,
        origin: 'clock',
        occurredAt,
        type: 'era_ended',
        payload: { eraId: 5 },
      };
      const failure = new Error('announce failed');
      bountiesQueries.findPlayerIdsToSettleInEra.mockResolvedValue([4]);
      announcer.announce.mockRejectedValueOnce(failure);

      await expect(service.handle(eraEnded)).rejects.toBe(failure);
      await service.handle(eraEnded);

      expect(bountiesQueries.findPlayerIdsToSettleInEra.mock.calls).toEqual([
        [{ eraId: 5, settledAt: occurredAt }],
        [{ eraId: 5, settledAt: occurredAt }],
      ]);
      const announced = { playerId: 4, settledAt: occurredAt, silent: false };
      expect(announcer.announce.mock.calls).toEqual([[announced], [announced]]);
    });
  });
});

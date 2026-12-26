import { DB } from '@blood-bowl-tracker/db';
import type { MockDbResult } from '@blood-bowl-tracker/db/test-helpers';
import { mockDb } from '@blood-bowl-tracker/db/test-helpers';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { SppAwardValuesService } from '../spp/spp-award-values.service';
import { MatchEventsService } from './match-events.service';
import { PlayerKilledEventsService } from './player-killed-events.service';

const deathRow = {
  id: 1,
  matchId: 10,
  actingMatchTeamId: 100,
  consequenceMatchTeamId: 101,
  actingPlayerId: 9,
  consequencePlayerId: 5,
  actionType: 'death',
  consequenceType: 'death',
};

describe('MatchEventsService game events', () => {
  let service: MatchEventsService;
  let killedEvents: MockProxy<PlayerKilledEventsService>;
  const externalIds = [{ externalSystemId: 1, externalId: 'e1' }];
  const base = { matchId: 10, externalIds };

  async function build(...rowsPerQuery: unknown[][]): Promise<MockDbResult> {
    const dbMock = mockDb(...rowsPerQuery);
    const moduleRef = await Test.createTestingModule({
      providers: [
        MatchEventsService,
        { provide: DB, useValue: dbMock.db },
        {
          provide: SppAwardValuesService,
          useValue: mock<SppAwardValuesService>(),
        },
        { provide: PlayerKilledEventsService, useValue: killedEvents },
      ],
    }).compile();
    service = moduleRef.get(MatchEventsService);
    return dbMock;
  }

  beforeEach(() => {
    killedEvents = mock<PlayerKilledEventsService>();
  });

  it('reads the previous row under a lock and passes the acting team era on a death update', async () => {
    // query 0: match teams; 1: external-id lookup; 2: previous row; 3: update
    const previous = { ...deathRow, actingPlayerId: 8 };
    const { chains } = await build(
      [
        { id: 100, teamEraId: 500 },
        { id: 101, teamEraId: 501 },
      ],
      [{ ownerId: 1, externalSystemId: 1, externalId: 'e1' }],
      [previous],
      [deathRow],
    );

    await service.upsert({
      ...base,
      actingTeamEraId: 500,
      consequenceType: 'death',
      actionType: 'death',
    });

    expect(chains[2]?.for).toHaveBeenCalledWith('update');
    expect(killedEvents.publishIfNewDeath).toHaveBeenCalledWith(
      { row: deathRow, previous, killerTeamEraId: 500 },
      expect.anything(),
    );
  });

  it('passes an undefined previous row and no team era for a created death without an acting team', async () => {
    const created = { ...deathRow, actingMatchTeamId: null };
    await build([{ id: 100, teamEraId: 500 }], [], [created]);

    await service.upsert({
      ...base,
      consequenceType: 'death',
      actionType: 'death',
    });

    expect(killedEvents.publishIfNewDeath).toHaveBeenCalledWith(
      { row: created, previous: undefined, killerTeamEraId: undefined },
      expect.anything(),
    );
  });

  it('reads the previous row for a payload that only sets the victim', async () => {
    const previous = { ...deathRow, consequencePlayerId: null };
    const { chains } = await build(
      [{ id: 100, teamEraId: 500 }],
      [{ ownerId: 1, externalSystemId: 1, externalId: 'e1' }],
      [previous],
      [deathRow],
    );

    await service.upsert({ ...base, consequencePlayerId: 5 });

    expect(chains[2]?.for).toHaveBeenCalledWith('update');
    expect(killedEvents.publishIfNewDeath).toHaveBeenCalledWith(
      { row: deathRow, previous, killerTeamEraId: 500 },
      expect.anything(),
    );
  });

  it('reads the previous row for a payload that only sets the killer player', async () => {
    const previous = { ...deathRow, actingPlayerId: null };
    const { chains } = await build(
      [{ id: 100, teamEraId: 500 }],
      [{ ownerId: 1, externalSystemId: 1, externalId: 'e1' }],
      [previous],
      [deathRow],
    );

    await service.upsert({ ...base, actingPlayerId: 9 });

    expect(chains[2]?.for).toHaveBeenCalledWith('update');
    expect(killedEvents.publishIfNewDeath).toHaveBeenCalledWith(
      { row: deathRow, previous, killerTeamEraId: 500 },
      expect.anything(),
    );
  });

  it('reads the previous row for a payload that only sets the killer team era', async () => {
    const previous = { ...deathRow, actingMatchTeamId: null };
    const { chains } = await build(
      [{ id: 100, teamEraId: 500 }],
      [{ ownerId: 1, externalSystemId: 1, externalId: 'e1' }],
      [previous],
      [deathRow],
    );

    await service.upsert({ ...base, actingTeamEraId: 500 });

    expect(chains[2]?.for).toHaveBeenCalledWith('update');
    expect(killedEvents.publishIfNewDeath).toHaveBeenCalledWith(
      { row: deathRow, previous, killerTeamEraId: 500 },
      expect.anything(),
    );
  });

  it('hands a non-death row with an acting player to the death check, which decides', async () => {
    const touchdown = {
      ...deathRow,
      consequenceType: null,
      consequencePlayerId: null,
      actionType: 'touchdown',
    };
    await build(
      [{ id: 100, teamEraId: 500 }],
      [{ ownerId: 1, externalSystemId: 1, externalId: 'e1' }],
      [touchdown],
      [touchdown],
    );

    await service.upsert({
      ...base,
      actingPlayerId: 9,
      actionType: 'touchdown',
    });

    expect(killedEvents.publishIfNewDeath).toHaveBeenCalledWith(
      { row: touchdown, previous: touchdown, killerTeamEraId: 500 },
      expect.anything(),
    );
  });

  it('does not read the previous row when the payload clears the victim', async () => {
    const { chains } = await build(
      [{ id: 100, teamEraId: 500 }],
      [{ ownerId: 1, externalSystemId: 1, externalId: 'e1' }],
      [{ ...deathRow, consequencePlayerId: null }],
    );

    await service.upsert({ ...base, consequencePlayerId: null });

    expect(chains.every((chain) => chain.for.mock.calls.length === 0)).toBe(
      true,
    );
    expect(killedEvents.publishIfNewDeath).not.toHaveBeenCalled();
  });

  it('neither reads the previous row nor publishes for a non-death upsert', async () => {
    const { chains } = await build(
      [{ id: 100, teamEraId: 500 }],
      [{ ownerId: 1, externalSystemId: 1, externalId: 'e1' }],
      [{ ...deathRow, consequenceType: null }],
    );

    await service.upsert({ ...base, actionType: 'touchdown' });

    expect(chains.every((chain) => chain.for.mock.calls.length === 0)).toBe(
      true,
    );
    expect(killedEvents.publishIfNewDeath).not.toHaveBeenCalled();
  });
});

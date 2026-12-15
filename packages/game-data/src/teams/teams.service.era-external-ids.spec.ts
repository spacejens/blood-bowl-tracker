import type { Db } from '@blood-bowl-tracker/db';
import { DB, teamEraExternalIds } from '@blood-bowl-tracker/db';
import type { QueryChain } from '@blood-bowl-tracker/db/test-helpers';
import { firstCallArg, mockDb } from '@blood-bowl-tracker/db/test-helpers';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { TeamsService } from './teams.service';
import { fakeTeam } from './teams.service.test-helpers';

const ROSTER = { externalSystemId: 1, externalId: 'roster-uuid' };
const LEGACY = { externalSystemId: 1, externalId: '220540' };

describe('TeamsService team-era external ids', () => {
  let service: TeamsService;

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function build(
    ...rowsPerQuery: unknown[][]
  ): Promise<{ db: Db; chains: QueryChain[] }> {
    const { db, chains } = mockDb(...rowsPerQuery);
    const moduleRef = await Test.createTestingModule({
      providers: [TeamsService, { provide: DB, useValue: db }],
    }).compile();
    service = moduleRef.get(TeamsService);
    return { db, chains };
  }

  const data = {
    name: '40 grinders',
    raceId: 5,
    coachId: 9,
    eras: [20],
    eraExternalIds: [ROSTER],
    externalIds: [{ externalSystemId: 1, externalId: '40g' }],
  };

  // Queries 0-4 are the team upsert and era sync (see teams.service.upsert.spec.ts):
  // 0 team external-id lookup, 1 team insert, 2 team external-id insert,
  // 3 existing team_eras, 4 team_eras insert. Then 5 is the team-era
  // external-id lookup and 6 its insert.

  it("records the ids on the team era of the call's era", async () => {
    const { db, chains } = await build(
      [],
      [fakeTeam],
      [],
      [],
      [{ id: 100, eraId: 20 }],
      [],
      [],
    );

    await service.upsert(data);

    expect(chains).toHaveLength(7);
    expect(db.insert).toHaveBeenCalledWith(teamEraExternalIds);
    expect(firstCallArg(chains[6].values)).toEqual([
      { teamEraId: 100, ...ROSTER },
    ]);
  });

  it('records them on a team era that was already linked', async () => {
    const { chains } = await build(
      [],
      [fakeTeam],
      [],
      [{ id: 100, eraId: 20 }],
      [],
      [],
    );

    await service.upsert(data);

    expect(chains).toHaveLength(6);
    expect(firstCallArg(chains[5].values)).toEqual([
      { teamEraId: 100, ...ROSTER },
    ]);
  });

  it('inserts only the ids the team era does not have yet', async () => {
    const { chains } = await build(
      [],
      [fakeTeam],
      [],
      [{ id: 100, eraId: 20 }],
      [{ ownerId: 100, ...ROSTER }],
      [],
    );

    await service.upsert({ ...data, eraExternalIds: [ROSTER, LEGACY] });

    expect(firstCallArg(chains[5].values)).toEqual([
      { teamEraId: 100, ...LEGACY },
    ]);
  });

  it('writes nothing when the team era already has every id', async () => {
    const { db, chains } = await build(
      [],
      [fakeTeam],
      [],
      [{ id: 100, eraId: 20 }],
      [{ ownerId: 100, ...ROSTER }],
    );

    await service.upsert(data);

    expect(chains).toHaveLength(5);
    expect(db.insert).not.toHaveBeenCalledWith(teamEraExternalIds);
  });

  it('skips an id that belongs to another team era instead of throwing', async () => {
    const { db, chains } = await build(
      [],
      [fakeTeam],
      [],
      [{ id: 100, eraId: 20 }],
      [{ ownerId: 101, ...ROSTER }],
    );

    await expect(
      service.upsert({ ...data, eraExternalIds: [ROSTER] }),
    ).resolves.toBeDefined();
    expect(chains).toHaveLength(5);
    expect(db.insert).not.toHaveBeenCalledWith(teamEraExternalIds);
  });

  it('logs a warning naming the id and both team eras when it skips one', async () => {
    const warn = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    await build(
      [],
      [fakeTeam],
      [],
      [{ id: 100, eraId: 20 }],
      [{ ownerId: 101, ...ROSTER }],
    );

    await service.upsert(data);

    expect(warn).toHaveBeenCalledWith(
      'Skipping team era external id 1/roster-uuid for team era 100: it already belongs to team era 101',
    );
  });

  it('still inserts the free ids when another is owned elsewhere', async () => {
    const { chains } = await build(
      [],
      [fakeTeam],
      [],
      [{ id: 100, eraId: 20 }],
      [{ ownerId: 101, ...ROSTER }],
      [],
    );

    await service.upsert({ ...data, eraExternalIds: [ROSTER, LEGACY] });

    expect(firstCallArg(chains[5].values)).toEqual([
      { teamEraId: 100, ...LEGACY },
    ]);
  });

  it('runs no team-era external-id query without eraExternalIds', async () => {
    const { db, chains } = await build(
      [],
      [fakeTeam],
      [],
      [{ id: 100, eraId: 20 }],
    );

    await service.upsert({ ...data, eraExternalIds: undefined });

    expect(chains).toHaveLength(4);
    expect(db.insert).not.toHaveBeenCalledWith(teamEraExternalIds);
  });
});

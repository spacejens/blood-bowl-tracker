import type { Db } from '@blood-bowl-tracker/db';
import { DB, teamEras, teams } from '@blood-bowl-tracker/db';
import type { QueryChain } from '@blood-bowl-tracker/db/test-helpers';
import { firstCallArg, mockDb } from '@blood-bowl-tracker/db/test-helpers';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { TeamNameCasingService } from './team-name-casing.service';
import { TeamsService, TeamUpsertConflictError } from './teams.service';
import { fakeTeam } from './teams.service.test-helpers';

describe('TeamsService', () => {
  let service: TeamsService;

  async function build(...rowsPerQuery: unknown[][]): Promise<{
    db: Db;
    chains: QueryChain[];
  }> {
    const { db, chains } = mockDb(...rowsPerQuery);
    const moduleRef = await Test.createTestingModule({
      providers: [
        TeamsService,
        TeamNameCasingService,
        { provide: DB, useValue: db },
      ],
    }).compile();
    service = moduleRef.get(TeamsService);
    return { db, chains };
  }

  const baseData = {
    name: '40 grinders',
    raceId: 5,
    coachId: 9,
    eras: [20],
    externalIds: [
      { externalSystemId: 1, externalId: '40g' },
      { externalSystemId: 2, externalId: '40 grinders' },
    ],
  };

  it('creates a new team with its eras when no external IDs match', async () => {
    // query 0: external-id lookup finds nothing; query 1: the insert returns
    // the row; query 2: both external IDs are new, so they get inserted;
    // query 3: no existing team_eras rows; query 4: the one era link is new
    // and gets inserted.
    const { db, chains } = await build(
      [],
      [fakeTeam],
      [],
      [],
      [{ id: 100, eraId: 20 }],
    );

    const result = await service.upsert(baseData);

    expect(result).toEqual({
      team: { ...fakeTeam, eras: [{ id: 100, eraId: 20 }] },
      created: true,
    });
    expect(chains).toHaveLength(5);
    expect(db.insert).toHaveBeenCalledWith(teams);
    expect(db.update).not.toHaveBeenCalled();
  });

  it('inserts the team with its name, raceId and coachId', async () => {
    const { chains } = await build(
      [],
      [fakeTeam],
      [],
      [],
      [{ id: 100, eraId: 20 }],
    );

    await service.upsert(baseData);

    expect(firstCallArg(defined(chains[1]).values)).toEqual({
      name: '40 grinders',
      raceId: 5,
      coachId: 9,
    });
  });

  it('creates a team sent in all capitals with each word capitalised', async () => {
    const { chains } = await build(
      [],
      [fakeTeam],
      [],
      [],
      [{ id: 100, eraId: 20 }],
    );

    await service.upsert({ ...baseData, name: 'LORDS OF THE PIT' });

    expect(firstCallArg(defined(chains[1]).values)).toEqual({
      name: 'Lords Of The Pit',
      raceId: 5,
      coachId: 9,
    });
  });

  it('creates a curated team with the name exactly as written', async () => {
    const { chains } = await build(
      [],
      [fakeTeam],
      [],
      [],
      [{ id: 100, eraId: 20 }],
    );

    await service.upsert({
      ...baseData,
      name: 'SKF STARS',
      renameExisting: true,
    });

    expect(firstCallArg(defined(chains[1]).values)).toEqual({
      name: 'SKF STARS',
      raceId: 5,
      coachId: 9,
    });
  });

  it('updates a team from a payload that carries no name', async () => {
    const { chains } = await build(
      [{ ownerId: 1, externalSystemId: 1, externalId: '40g' }],
      [fakeTeam],
      [],
    );

    await service.upsert({
      raceId: 5,
      eras: [],
      externalIds: [{ externalSystemId: 1, externalId: '40g' }],
    });

    expect(firstCallArg(defined(chains[1]).set)).toEqual({ raceId: 5 });
  });

  it('updates the matching team when exactly one external ID matches', async () => {
    // query 0: external-id lookup finds one owner; query 1: the update
    // returns the row; query 2: the one still-missing external ID gets
    // inserted; query 3: no existing team_eras rows; query 4: the one era
    // link is new and gets inserted.
    const { db, chains } = await build(
      [{ ownerId: 1, externalSystemId: 1, externalId: '40g' }],
      [fakeTeam],
      [],
      [],
      [{ id: 100, eraId: 20 }],
    );

    const result = await service.upsert(baseData);

    expect(result.created).toBe(false);
    expect(chains).toHaveLength(5);
    expect(db.update).toHaveBeenCalledWith(teams);
  });

  it('throws TeamUpsertConflictError when external IDs match different teams', async () => {
    const { db, chains } = await build([
      { ownerId: 1, externalSystemId: 1, externalId: '40g' },
      { ownerId: 2, externalSystemId: 2, externalId: '40 grinders' },
    ]);

    await expect(service.upsert(baseData)).rejects.toThrow(
      TeamUpsertConflictError,
    );
    expect(chains).toHaveLength(1);
    expect(db.insert).not.toHaveBeenCalled();
    expect(db.update).not.toHaveBeenCalled();
  });

  it('inserts only the external IDs that are new for an existing team', async () => {
    const { chains } = await build(
      [{ ownerId: 1, externalSystemId: 1, externalId: '40g' }],
      [fakeTeam],
      [],
      [],
      [{ id: 100, eraId: 20 }],
    );

    await service.upsert(baseData);

    expect(firstCallArg(defined(chains[2]).values)).toEqual([
      { teamId: 1, externalSystemId: 2, externalId: '40 grinders' },
    ]);
  });

  it('inserts a team_eras row for an era not linked yet and returns the full set', async () => {
    // No external IDs match (created=true, both are new -> query 2 insert
    // runs), no existing team_eras rows (query 3), so the one era link is new
    // and gets inserted (query 4).
    const { chains } = await build(
      [],
      [fakeTeam],
      [],
      [],
      [{ id: 100, eraId: 20 }],
    );

    const result = await service.upsert(baseData);

    expect(chains).toHaveLength(5);
    expect(firstCallArg(defined(chains[4]).values)).toEqual([
      { teamId: 1, eraId: 20 },
    ]);
    expect(result.team.eras).toEqual([{ id: 100, eraId: 20 }]);
  });

  it('does not insert a team_eras row for an era already linked', async () => {
    // query 3 (existing team_eras) returns the era already linked, so
    // toInsert is empty and query 4 (the team_eras insert) never runs.
    const { db, chains } = await build([], [fakeTeam], [], [{ eraId: 20 }]);

    const result = await service.upsert(baseData);

    expect(chains).toHaveLength(4);
    expect(db.insert).not.toHaveBeenCalledWith(teamEras);
    expect(result.team.eras).toEqual([{ eraId: 20 }]);
  });

  it('treats an omitted eras array as no era changes', async () => {
    // Only one external ID this time, so query 2 (join-table insert) still
    // runs (it's new); query 3 (existing team_eras) returns the era already
    // linked, and eras: [] means toInsert is empty regardless, so query 4
    // (the team_eras insert) never runs.
    const { db, chains } = await build([], [fakeTeam], [], [{ eraId: 20 }]);

    const result = await service.upsert({
      name: '40 grinders',
      raceId: 5,
      coachId: 9,
      eras: [],
      externalIds: [{ externalSystemId: 1, externalId: '40g' }],
    });

    expect(chains).toHaveLength(4);
    expect(db.insert).not.toHaveBeenCalledWith(teamEras);
    expect(result.team.eras).toEqual([{ eraId: 20 }]);
  });

  it('updates only the supplied column, leaving raceId and coachId alone', async () => {
    const { chains } = await build(
      [{ ownerId: 1, externalSystemId: 1, externalId: '40g' }],
      [fakeTeam],
      [],
    );

    await service.upsert({
      name: '40 Grinders II',
      renameExisting: true,
      eras: [],
      externalIds: [{ externalSystemId: 1, externalId: '40g' }],
    });

    expect(firstCallArg(defined(chains[1]).set)).toEqual({
      name: '40 Grinders II',
    });
  });

  it('leaves the name out of an update that does not ask to rename', async () => {
    const { chains } = await build(
      [{ ownerId: 1, externalSystemId: 1, externalId: '40g' }],
      [fakeTeam],
      [],
      [],
      [{ id: 100, eraId: 20 }],
    );

    await service.upsert({ ...baseData, name: 'RAW SOURCE NAME' });

    expect(firstCallArg(defined(chains[1]).set)).toEqual({
      raceId: 5,
      coachId: 9,
    });
  });

  it('renames on update when the payload asks to', async () => {
    const { chains } = await build(
      [{ ownerId: 1, externalSystemId: 1, externalId: '40g' }],
      [fakeTeam],
      [],
      [],
      [{ id: 100, eraId: 20 }],
    );

    await service.upsert({
      ...baseData,
      name: '40 GRINDERS II',
      renameExisting: true,
    });

    expect(firstCallArg(defined(chains[1]).set)).toEqual({
      name: '40 GRINDERS II',
      raceId: 5,
      coachId: 9,
    });
  });
});

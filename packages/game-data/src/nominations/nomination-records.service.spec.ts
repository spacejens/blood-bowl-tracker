import {
  competitionNominations,
  DB,
  isNull,
  nominations,
  takesNominationsNow,
} from '@blood-bowl-tracker/db';
import type { QueryOutcome } from '@blood-bowl-tracker/db/test-helpers';
import {
  containsCondition,
  extractAllFilterValues,
  firstCallArg,
  mockDb,
} from '@blood-bowl-tracker/db/test-helpers';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import type { RemoveNominationRefusal } from './nomination-records.service';
import { NominationRecordsService } from './nomination-records.service';

async function makeService(...rowsPerQuery: QueryOutcome[]) {
  const mocked = mockDb(...rowsPerQuery);
  const moduleRef = await Test.createTestingModule({
    providers: [NominationRecordsService, { provide: DB, useValue: mocked.db }],
  }).compile();
  return { ...mocked, service: moduleRef.get(NominationRecordsService) };
}

const input = {
  competitionId: 32,
  playerId: 7,
  matchId: undefined,
  reason: 'Three touchdowns',
  nominatorDiscordUserId: '111',
  byBot: false,
};

const stored = {
  nominatorDiscordUserId: '111',
  channelMessageId: '900',
  stage: 'open',
  takesNominations: true,
};
const owner = { discordUserId: '111', isAdmin: false };
const admin = { discordUserId: '222', isAdmin: true };

describe('NominationRecordsService', () => {
  describe('create', () => {
    it('stores the nomination in the transaction that locks the stage', async () => {
      const { service, chains, transaction } = await makeService(
        [{ id: 1 }],
        [{ id: 5 }],
      );

      await expect(service.create(input)).resolves.toEqual({
        outcome: 'created',
        nominationId: 5,
      });
      expect(transaction).toHaveBeenCalledTimes(1);
      const check = defined(chains[0]);
      expect(extractAllFilterValues(firstCallArg(check.where))).toContain(32);
      expect(
        containsCondition(
          firstCallArg(check.where),
          takesNominationsNow(competitionNominations),
        ),
      ).toBe(true);
      expect(check.for).toHaveBeenCalledWith('share');
      expect(defined(chains[1]).values).toHaveBeenCalledWith({
        ...input,
        matchId: null,
      });
    });

    it('stores the match a nomination is about', async () => {
      const { service, chains } = await makeService([{ id: 1 }], [{ id: 5 }]);

      await service.create({ ...input, matchId: 44 });

      expect(defined(chains[1]).values).toHaveBeenCalledWith(
        expect.objectContaining({ matchId: 44 }),
      );
    });

    it('stores nothing for a competition that takes no nominations', async () => {
      const { service, chains } = await makeService([]);

      await expect(service.create(input)).resolves.toEqual({
        outcome: 'closed',
      });
      expect(chains).toHaveLength(1);
    });

    it("answers duplicate when the bot's nomination is already stored", async () => {
      const violation = Object.assign(new Error('duplicate key'), {
        code: '23505',
        table_name: 'nominations',
      });
      const { service } = await makeService([{ id: 1 }], violation);

      await expect(service.create({ ...input, byBot: true })).resolves.toEqual({
        outcome: 'duplicate',
      });
    });

    it('rethrows any other failure of the insert', async () => {
      const failure = Object.assign(new Error('missing player'), {
        code: '23503',
        table_name: 'nominations',
      });
      const { service } = await makeService([{ id: 1 }], failure);

      await expect(service.create(input)).rejects.toBe(failure);
    });

    it('fails when the insert gives no row back', async () => {
      const { service } = await makeService([{ id: 1 }], []);

      await expect(service.create(input)).rejects.toThrow(
        'Inserting a nomination returned no row',
      );
    });
  });

  describe('setChannelMessageId', () => {
    it('stores the post of a standing nomination', async () => {
      const { service, chains } = await makeService([{ id: 5 }]);

      await expect(service.setChannelMessageId(5, '900')).resolves.toBe(true);
      const update = defined(chains[0]);
      expect(update.set).toHaveBeenCalledWith({ channelMessageId: '900' });
      expect(extractAllFilterValues(firstCallArg(update.where))).toEqual([5]);
      expect(
        containsCondition(
          firstCallArg(update.where),
          isNull(nominations.removedAt),
        ),
      ).toBe(true);
    });

    it('says so when the nomination has been removed', async () => {
      const { service } = await makeService([]);

      await expect(service.setChannelMessageId(5, '900')).resolves.toBe(false);
    });
  });

  describe('remove', () => {
    it.each([
      ['its nominator while nominations are open', owner, stored],
      [
        'an admin during voting',
        admin,
        { ...stored, stage: 'voting', takesNominations: false },
      ],
      [
        'an admin during a re-vote',
        admin,
        { ...stored, stage: 'revote', takesNominations: false },
      ],
    ])('lets %s remove it', async (_name, by, row) => {
      const { service, chains, transaction } = await makeService([row]);

      await expect(service.remove(5, by)).resolves.toEqual({
        outcome: 'removed',
        channelMessageId: '900',
      });
      expect(transaction).toHaveBeenCalledTimes(1);
      const read = defined(chains[0]);
      expect(
        containsCondition(
          firstCallArg(read.where),
          isNull(nominations.removedAt),
        ),
      ).toBe(true);
      expect(read.for).toHaveBeenCalledWith('update');
      const update = defined(chains[1]);
      expect(update.set).toHaveBeenCalledWith({
        removedAt: expect.any(Date) as unknown,
      });
      expect(extractAllFilterValues(firstCallArg(update.where))).toEqual([5]);
    });

    interface Refused {
      who: string;
      outcome: RemoveNominationRefusal;
      by: typeof owner;
      rows: (typeof stored)[];
    }

    it.each<Refused>([
      {
        who: 'a missing or removed nomination',
        outcome: 'not_found',
        by: admin,
        rows: [],
      },
      {
        who: "somebody else's nomination",
        outcome: 'not_owner',
        by: { discordUserId: '222', isAdmin: false },
        rows: [stored],
      },
      {
        who: 'a nominator once nominations are closed',
        outcome: 'closed',
        by: owner,
        rows: [{ ...stored, stage: 'voting', takesNominations: false }],
      },
      {
        who: 'an admin once the trophy is awarded',
        outcome: 'awarded',
        by: admin,
        rows: [{ ...stored, stage: 'awarded', takesNominations: false }],
      },
      {
        who: 'an admin once voting ended without an award',
        outcome: 'unawarded',
        by: admin,
        rows: [{ ...stored, stage: 'unawarded', takesNominations: false }],
      },
      {
        who: 'a nominator once the trophy is awarded',
        outcome: 'awarded',
        by: owner,
        rows: [{ ...stored, stage: 'awarded', takesNominations: false }],
      },
    ])('refuses $who', async ({ outcome, by, rows }) => {
      const { service, chains } = await makeService(rows);

      await expect(service.remove(5, by)).resolves.toEqual({ outcome });
      expect(chains).toHaveLength(1);
    });
  });
});

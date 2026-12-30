import { DB } from '@blood-bowl-tracker/db';
import type { QueryOutcome } from '@blood-bowl-tracker/db/test-helpers';
import { mockDb } from '@blood-bowl-tracker/db/test-helpers';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { NominationBallotRecordsService } from './nomination-ballot-records.service';

const NOW = new Date('2026-12-28T12:00:00Z');
const END = new Date('2026-12-29T12:00:00Z');
const row = {
  competitionId: 32,
  competitionName: 'Season 32',
  stage: 'voting',
  votingEndsAt: null,
  revoteEndsAt: null,
};
const message = {
  id: 1,
  position: 0,
  discordMessageId: '900',
  contentHash: 'abc',
};
const storedMessage = {
  ...message,
  competitionId: 32,
  competitionName: 'Season 32',
  round: 'voting',
};
const round = { competitionId: 32, round: 'voting' } as const;
const named = { ...round, competitionName: 'Season 32' };

async function makeService(...rows: QueryOutcome[]) {
  const mocked = mockDb(...rows);
  const moduleRef = await Test.createTestingModule({
    providers: [
      NominationBallotRecordsService,
      { provide: DB, useValue: mocked.db },
    ],
  }).compile();
  return { ...mocked, service: moduleRef.get(NominationBallotRecordsService) };
}

describe('NominationBallotRecordsService', () => {
  it('lists a round without a deadline as pending, with what was posted', async () => {
    const { service } = await makeService([row], [storedMessage]);

    await expect(service.list()).resolves.toEqual([
      { ...named, status: 'pending', messages: [message] },
    ]);
  });

  it('lists a round with a deadline as running', async () => {
    const { service } = await makeService(
      [{ ...row, votingEndsAt: END }],
      [storedMessage],
    );

    await expect(service.list()).resolves.toEqual([
      { ...named, status: 'running', endsAt: END, messages: [message] },
    ]);
  });

  it('lists the ballot of an earlier round before the current one', async () => {
    const { service } = await makeService(
      [{ ...row, stage: 'revote', votingEndsAt: NOW }],
      [storedMessage],
    );

    await expect(service.list()).resolves.toEqual([
      { ...named, status: 'over', messages: [message] },
      { ...named, round: 'revote', status: 'pending', messages: [] },
    ]);
  });

  it('stores a posted message', async () => {
    const { service, chains } = await makeService([message]);
    const posted = {
      ...round,
      position: 0,
      discordMessageId: '900',
      contentHash: 'abc',
    };

    await expect(service.addMessage(posted)).resolves.toEqual(message);
    expect(chains[0]?.values).toHaveBeenCalledWith(posted);
  });

  it('refuses an insert that returned nothing', async () => {
    const { service } = await makeService([]);

    await expect(
      service.addMessage({
        ...round,
        position: 0,
        discordMessageId: '900',
        contentHash: 'abc',
      }),
    ).rejects.toThrow('returned no row');
  });

  it('updates what a message shows and whether it stands', async () => {
    const { service, chains } = await makeService();

    await service.setContentHash(1, 'def');
    await service.markRemoved(1, NOW);
    await service.markClosed(round, NOW);

    expect(chains.map((chain) => chain.set.mock.calls)).toEqual([
      [[{ contentHash: 'def' }]],
      [[{ removedAt: NOW }]],
      [[{ closedAt: NOW }]],
    ]);
  });

  it.each([
    ['voting', { votingEndsAt: END }],
    ['revote', { revoteEndsAt: END }],
  ] as const)('starts a %s round', async (name, columns) => {
    const { service, chains } = await makeService([{ id: 1 }]);

    await expect(
      service.start({ competitionId: 32, round: name }, END),
    ).resolves.toBe(true);
    expect(chains[0]?.set).toHaveBeenCalledWith(columns);
  });

  it('says so when the round could not be started', async () => {
    const { service } = await makeService([]);

    await expect(service.start(round, END)).resolves.toBe(false);
  });
});

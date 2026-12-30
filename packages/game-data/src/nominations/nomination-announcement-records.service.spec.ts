import { competitionNominations, DB, gt, isNull } from '@blood-bowl-tracker/db';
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
import { mock } from 'vitest-mock-extended';

import type { DueNominationAnnouncement } from './nomination-announcement-records.service';
import { NominationAnnouncementRecordsService } from './nomination-announcement-records.service';
import { NominationStagesService } from './nomination-stages.service';
import { NominationVoteTallyService } from './nomination-vote-tally.service';

const NOW = new Date('2026-12-28T12:00:00Z');
const GRACE_END = new Date('2026-12-28T14:00:00Z');

const openRow = {
  competitionId: 32,
  competitionName: 'Major Season 32',
  type: 'season',
  playoffPlaces: 4,
  stage: 'open',
  graceEndsAt: null,
  openAnnouncedAt: null,
  revoteCandidatePlayerIds: null,
};
const named = { competitionId: 32, competitionName: 'Major Season 32' };
const opening: DueNominationAnnouncement = { kind: 'opening', ...named };
const lastCall: DueNominationAnnouncement = {
  kind: 'last_call',
  ...named,
  graceEndsAt: GRACE_END,
};
const lateOpening: DueNominationAnnouncement = {
  kind: 'late_opening',
  ...named,
  graceEndsAt: GRACE_END,
};
const result: DueNominationAnnouncement = {
  kind: 'result',
  ...named,
  afterRevote: false,
  winners: ['Griff'],
  candidates: [],
};

async function makeService(...rowsPerQuery: QueryOutcome[]) {
  const mocked = mockDb(...rowsPerQuery);
  const stages = mock<NominationStagesService>();
  stages.isDecided.mockResolvedValue(false);
  const tally = mock<NominationVoteTallyService>();
  const moduleRef = await Test.createTestingModule({
    providers: [
      NominationAnnouncementRecordsService,
      { provide: DB, useValue: mocked.db },
      { provide: NominationStagesService, useValue: stages },
      { provide: NominationVoteTallyService, useValue: tally },
    ],
  }).compile();
  return {
    ...mocked,
    stages,
    tally,
    service: moduleRef.get(NominationAnnouncementRecordsService),
  };
}

describe('NominationAnnouncementRecordsService', () => {
  describe('due', () => {
    it('announces an open competition as opening', async () => {
      const { service, stages } = await makeService([openRow]);

      await expect(service.due(NOW)).resolves.toEqual([opening]);
      expect(stages.isDecided).toHaveBeenCalledWith(32, {
        type: 'season',
        playoffPlaces: 4,
      });
    });

    it('leaves out an open competition whose grace period is about to start', async () => {
      const { service, stages } = await makeService([openRow]);
      stages.isDecided.mockResolvedValue(true);

      await expect(service.due(NOW)).resolves.toEqual([]);
    });

    it.each([
      [NOW, lastCall],
      [null, lateOpening],
    ])(
      'with the opening announced at %s, announces a grace period accordingly',
      async (openAnnouncedAt, expected) => {
        const { service, stages } = await makeService([
          { ...openRow, graceEndsAt: GRACE_END, openAnnouncedAt },
        ]);

        await expect(service.due(NOW)).resolves.toEqual([expected]);
        expect(stages.isDecided).not.toHaveBeenCalled();
      },
    );

    it.each([
      [null, 'voting', false],
      [[7, 8], 'revote', true],
    ] as const)(
      'announces the result with re-vote candidates %j',
      async (revoteCandidatePlayerIds, round, afterRevote) => {
        const griff = { playerId: 7, playerName: 'Griff', votes: 2 };
        const zara = { playerId: 8, playerName: 'Zara', votes: 1 };
        const { service, tally } = await makeService([
          {
            ...openRow,
            stage: 'awarded',
            graceEndsAt: GRACE_END,
            revoteCandidatePlayerIds,
          },
        ]);
        tally.tally.mockResolvedValue([griff, zara]);
        tally.leaders.mockReturnValue([griff]);

        await expect(service.due(NOW)).resolves.toEqual([
          {
            kind: 'result',
            ...named,
            afterRevote,
            winners: ['Griff'],
            candidates: [griff, zara],
          },
        ]);
        expect(tally.tally).toHaveBeenCalledWith(32, round);
      },
    );
  });

  describe('claim', () => {
    it.each([
      [opening, 'open', { openAnnouncedAt: NOW }],
      [lastCall, 'grace', { graceAnnouncedAt: NOW }],
      [lateOpening, 'grace', { openAnnouncedAt: NOW, graceAnnouncedAt: NOW }],
      [result, 'awarded', { resultAnnouncedAt: NOW }],
    ])('claims $kind in stage %s', async (announcement, stage, columns) => {
      const { service, chains } = await makeService([{ id: 1 }]);

      await expect(service.claim(announcement, NOW)).resolves.toBe(true);

      const update = defined(chains[0]);
      expect(update.set).toHaveBeenCalledWith(columns);
      const where = firstCallArg(update.where);
      expect(extractAllFilterValues(where)).toEqual(
        expect.arrayContaining([32, stage]),
      );
      expect(
        containsCondition(
          where,
          isNull(competitionNominations.openAnnouncedAt),
        ),
      ).toBe('openAnnouncedAt' in columns);
      expect(
        containsCondition(
          where,
          isNull(competitionNominations.graceAnnouncedAt),
        ),
      ).toBe('graceAnnouncedAt' in columns);
      expect(
        containsCondition(
          where,
          isNull(competitionNominations.resultAnnouncedAt),
        ),
      ).toBe('resultAnnouncedAt' in columns);
      expect(
        containsCondition(where, gt(competitionNominations.graceEndsAt, NOW)),
      ).toBe(stage === 'grace');
    });

    it('says so when there was nothing left to claim', async () => {
      const { service } = await makeService([]);

      await expect(service.claim(opening, NOW)).resolves.toBe(false);
    });
  });

  describe('release', () => {
    it.each([
      [opening, { openAnnouncedAt: null }],
      [lastCall, { graceAnnouncedAt: null }],
      [lateOpening, { openAnnouncedAt: null, graceAnnouncedAt: null }],
      [result, { resultAnnouncedAt: null }],
    ])('clears what $kind claimed', async (announcement, columns) => {
      const { service, chains } = await makeService([]);

      await service.release(announcement);

      const update = defined(chains[0]);
      expect(update.set).toHaveBeenCalledWith(columns);
      expect(extractAllFilterValues(firstCallArg(update.where))).toEqual([32]);
    });
  });
});

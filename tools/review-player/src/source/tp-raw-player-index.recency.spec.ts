import {
  TpFileNameService,
  TpFilesReaderService,
  TpIdOrderService,
} from '@blood-bowl-tracker/read-tp-files';
import { LenientPropertyService } from '@blood-bowl-tracker/review-harness';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { ReviewPlayerConfigService } from '../config/review-player-config.service';
import { TpAttributeModifiersReaderService } from './tp-attribute-modifiers-reader.service';
import type { TpEraFixture } from './tp-files-fixtures.test-helpers';
import { stubTpFiles } from './tp-files-fixtures.test-helpers';
import { TpMatchRecencyService } from './tp-match-recency.service';
import { TpRawPlayerIndexService } from './tp-raw-player-index.service';

const LINE_UP_ID = 2477481;
/** Sorts after UUID_LATE in TP id order, so only the dates can put it first. */
const UUID_EARLY = 'f0000000-0000-4000-8000-000000000000';
const UUID_LATE = '400a295c-6de6-4f14-bea8-422dfd85cf4e';

/** One match file with the player's line-up entry, its total and status. */
function match(options: {
  id: string;
  total: number;
  state: number;
  startInstant?: string;
}): TpEraFixture {
  return {
    era: 'fourth-era',
    competition: 'ogretoberfest-14',
    name: `match_${options.id}.json`,
    body: {
      ...(options.startInstant === undefined
        ? {}
        : { scoreResume: { startInstant: options.startInstant } }),
      inscriptionLocal: {
        roster: {
          lineUps: [
            {
              id: LINE_UP_ID,
              name: 'Hubert Hårdråde',
              position: 'Flesh Golem',
              totalStarPlayerPoints: options.total,
              state: options.state,
            },
          ],
        },
      },
      matchEvents: [],
    },
  };
}

describe('TpRawPlayerIndexService match recency', () => {
  let service: TpRawPlayerIndexService;
  let files: TpEraFixture[];

  beforeEach(async () => {
    files = [];
    const config: MockProxy<ReviewPlayerConfigService> =
      mock<ReviewPlayerConfigService>();
    config.getDataDir.mockReturnValue('/data/tp');
    const tpFiles = mock<TpFilesReaderService>();
    stubTpFiles(tpFiles, { eras: files });
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpRawPlayerIndexService,
        TpFileNameService,
        // A pure chain, so passed real rather than mocked;
        // LenientPropertyService is part of it through TpMatchRecencyService.
        TpMatchRecencyService,
        TpIdOrderService,
        LenientPropertyService,
        TpAttributeModifiersReaderService,
        { provide: TpFilesReaderService, useValue: tpFiles },
        { provide: ReviewPlayerConfigService, useValue: config },
      ],
    }).compile();
    service = moduleRef.get(TpRawPlayerIndexService);
  });

  const early = () =>
    match({
      id: UUID_EARLY,
      total: 4,
      state: 1,
      startInstant: '2026-05-01T18:00:00Z',
    });
  const late = () =>
    match({
      id: UUID_LATE,
      total: 9,
      state: 16,
      startInstant: '2026-05-20T18:00:00Z',
    });

  it.each([
    ['the earlier match first', () => [early(), late()]],
    ['the later match first', () => [late(), early()]],
  ])(
    'takes the total and status of the UUID match played last, scanning %s',
    async (_label, order) => {
      files.push(...order());

      const aggregate = await service.aggregateFor(String(LINE_UP_ID));

      expect(aggregate?.totalStarPlayerPoints).toBe(9);
      expect(aggregate?.matchStatus).toEqual({
        file: `match_${UUID_LATE}.json`,
        state: 16,
        isActive: undefined,
      });
    },
  );

  it.each([
    ['the higher id first', ['200', '100']],
    ['the lower id first', ['100', '200']],
  ])(
    'orders numeric matches by id, not play time, scanning %s',
    async (_label, ids) => {
      const startOf: Record<string, string> = {
        '100': '2026-05-20T18:00:00Z',
        '200': '2026-05-01T18:00:00Z',
      };
      const totalOf: Record<string, number> = { '100': 4, '200': 9 };
      files.push(
        ...ids.map((id) =>
          match({
            id,
            total: defined(totalOf[id]),
            state: 1,
            startInstant: defined(startOf[id]),
          }),
        ),
      );

      const aggregate = await service.aggregateFor(String(LINE_UP_ID));

      expect(aggregate?.totalStarPlayerPoints).toBe(9);
      expect(aggregate?.matchStatus?.file).toBe('match_200.json');
    },
  );

  it.each([
    ['100, 200, UUID', ['100', '200', UUID_LATE]],
    ['200, UUID, 100', ['200', UUID_LATE, '100']],
    ['UUID, 100, 200', [UUID_LATE, '100', '200']],
    ['200, 100, UUID', ['200', '100', UUID_LATE]],
  ])(
    'orders two numeric matches and a UUID one by play time, whatever the scan order (%s)',
    async (_label, ids) => {
      // Pair by pair, 200 beats 100 by id, 100 beats the UUID by time and
      // the UUID beats 200 by time; over the whole set, 100 was played last.
      const startOf: Record<string, string> = {
        '100': '2026-05-20T18:00:00Z',
        '200': '2026-05-01T18:00:00Z',
        [UUID_LATE]: '2026-05-10T18:00:00Z',
      };
      const totalOf: Record<string, number> = {
        '100': 9,
        '200': 4,
        [UUID_LATE]: 6,
      };
      files.push(
        ...ids.map((id) =>
          match({
            id,
            total: defined(totalOf[id]),
            state: 1,
            startInstant: defined(startOf[id]),
          }),
        ),
      );

      const aggregate = await service.aggregateFor(String(LINE_UP_ID));

      expect(aggregate?.totalStarPlayerPoints).toBe(9);
      expect(aggregate?.matchStatus?.file).toBe('match_100.json');
    },
  );

  it('falls back to TP id order between UUID matches without a play time', async () => {
    files.push(
      match({ id: UUID_EARLY, total: 4, state: 1 }),
      match({ id: UUID_LATE, total: 9, state: 16 }),
    );

    const aggregate = await service.aggregateFor(String(LINE_UP_ID));

    expect(aggregate?.totalStarPlayerPoints).toBe(4);
    expect(aggregate?.matchStatus?.file).toBe(`match_${UUID_EARLY}.json`);
  });
});

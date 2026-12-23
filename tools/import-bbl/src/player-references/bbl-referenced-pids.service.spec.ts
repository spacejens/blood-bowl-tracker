import type { ImportError } from '@blood-bowl-tracker/import';
import { Test } from '@nestjs/testing';
import { load } from 'cheerio';
import { describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import type { BblBountyCard } from '../bounties/bounty-page-parser';
import { BountyPageParser } from '../bounties/bounty-page-parser';
import { BblMatchEventsReaderService } from '../match-events/bbl-match-events-reader.service';
import { BblCompetitionTrophyReaderService } from '../matches/bbl-competition-trophy-reader.service';
import type { CompetitionTrophyRows } from '../matches/competition-trophy-page-parser';
import type { BblMatchEvents } from '../matches/match-events-page-parser';
import { mockBblSourceReaderByType } from '../shared/bbl-source-reader-mock.test-helpers';
import type { BblPage } from '../source/bbl-page.types';
import { BblSourceReader } from '../source/bbl-source-reader';
import { BblReferencedPidsService } from './bbl-referenced-pids.service';

interface Seed {
  events?: BblMatchEvents[];
  trophyRows?: CompetitionTrophyRows[];
  /** One entry per bounty page: its cards, or an Error the parser throws. */
  bountyPages?: (BblBountyCard[] | Error)[];
}

async function makeService(seed: Seed = {}) {
  const matchEventsReader = mock<BblMatchEventsReaderService>();
  matchEventsReader.getMatchEventsByBblId.mockResolvedValue(
    new Map((seed.events ?? []).map((e) => [e.bblId, e])),
  );
  const trophyReader = mock<BblCompetitionTrophyReaderService>();
  trophyReader.getRowsByCompetitionId.mockResolvedValue(
    new Map((seed.trophyRows ?? []).map((rows, i) => [String(i), rows])),
  );
  const bountyPages = (seed.bountyPages ?? []).map((_cards, i): BblPage => ({
    type: 'bo',
    params: i === 0 ? {} : { l: 'p' },
    load: () => load(''),
  }));
  const parser: MockProxy<BountyPageParser> = mock<BountyPageParser>();
  parser.parseBountyPage.mockImplementation((page) => {
    const outcome = (seed.bountyPages ?? [])[bountyPages.indexOf(page)];
    if (outcome instanceof Error) {
      throw outcome;
    }
    return outcome ?? [];
  });
  const moduleRef = await Test.createTestingModule({
    providers: [
      BblReferencedPidsService,
      { provide: BblMatchEventsReaderService, useValue: matchEventsReader },
      { provide: BblCompetitionTrophyReaderService, useValue: trophyReader },
      {
        provide: BblSourceReader,
        useValue: mockBblSourceReaderByType({ bo: bountyPages }),
      },
      { provide: BountyPageParser, useValue: parser },
    ],
  }).compile();
  return {
    service: moduleRef.get(BblReferencedPidsService),
    matchEventsReader,
    trophyReader,
  };
}

const events = (
  bblId: string,
  actionPids: (string | undefined)[],
  consequencePids: (string | undefined)[],
): BblMatchEvents => ({
  bblId,
  homeTeamId: 'hme',
  awayTeamId: 'awy',
  actions: actionPids.map((pid) => ({
    actionType: 'touchdown',
    side: 'home',
    pid,
  })),
  consequences: consequencePids.map((pid) => ({
    consequenceType: 'death',
    side: 'away',
    pid,
  })),
});

const card = (pid: string): BblBountyCard => ({
  pid,
  total: 10000,
  donations: [],
});

describe('BblReferencedPidsService', () => {
  it('collects every named match-event action and consequence pid', async () => {
    const { service } = await makeService({
      events: [
        events('1', ['10', undefined], ['11']),
        events('2', ['12'], [undefined]),
      ],
    });

    await expect(service.collect([])).resolves.toEqual(
      new Set(['10', '11', '12']),
    );
  });

  it('collects every trophy player-prize pid', async () => {
    const { service } = await makeService({
      trophyRows: [
        {
          teamTrophies: [{ label: 'Major 1st', teamCode: 'hme' }],
          playerPrizes: [{ label: 'MVP', pid: '20' }],
        },
      ],
    });

    await expect(service.collect([])).resolves.toEqual(new Set(['20']));
  });

  it('collects every bounty-card pid, skipping a page that fails to parse', async () => {
    const { service } = await makeService({
      bountyPages: [[card('30')], new Error('unreadable'), [card('31')]],
    });
    const errors: never[] = [];

    await expect(service.collect(errors)).resolves.toEqual(
      new Set(['30', '31']),
    );
    expect(errors).toEqual([]);
  });

  it('keeps a reader page-parse error in the passed array and still collects the other pids', async () => {
    const { service, matchEventsReader } = await makeService({
      trophyRows: [
        {
          teamTrophies: [],
          playerPrizes: [{ label: 'MVP', pid: '20' }],
        },
      ],
      bountyPages: [[card('30')]],
    });
    const readerError: ImportError = {
      item: { kind: 'match-events', bblId: '1' },
      message: 'Match events page could not be parsed',
    };
    matchEventsReader.getMatchEventsByBblId.mockImplementation((errs) => {
      errs.push(readerError);
      return Promise.resolve(new Map<string, BblMatchEvents>());
    });
    const errors: ImportError[] = [];

    await expect(service.collect(errors)).resolves.toEqual(
      new Set(['20', '30']),
    );
    expect(errors).toEqual([readerError]);
  });

  it('hands its errors array to both memoized readers', async () => {
    const { service, matchEventsReader, trophyReader } = await makeService();
    const errors: never[] = [];

    await service.collect(errors);

    expect(matchEventsReader.getMatchEventsByBblId).toHaveBeenCalledWith(
      errors,
    );
    expect(trophyReader.getRowsByCompetitionId).toHaveBeenCalledWith(errors);
  });
});

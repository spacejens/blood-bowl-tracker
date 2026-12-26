import type { ImportError } from '@blood-bowl-tracker/api-contract';
import {
  ImportResultService,
  UpsertRecorderService,
} from '@blood-bowl-tracker/import-shared';
import type {
  TpPhaseFixtures,
  TpTournament,
} from '@blood-bowl-tracker/parse-tp';
import {
  PhaseFixturesParserService,
  TournamentParserService,
  TpMatchNameService,
} from '@blood-bowl-tracker/parse-tp';
import type { TpFetchSession } from '@blood-bowl-tracker/scrape-tp';
import {
  TpBlockedError,
  TpFetcherService,
} from '@blood-bowl-tracker/scrape-tp';
import type { TpBaseUrls } from '@blood-bowl-tracker/tp-paths';
import { TpTournamentPathsService } from '@blood-bowl-tracker/tp-paths';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { TpBracketFetchService } from './tp-bracket-fetch.service';
import { TpRequestFetchService } from './tp-request-fetch.service';

const API = 'https://tp.example/api/';
const SCORES = 'https://tp.example/blood-bowl/s30/scores';
const phasePath = (phaseId: number) =>
  `tournament/s30/phases?page=0&pageSize=50&phaseId=${phaseId}&type=COACH`;
const phaseUrl = (phaseId: number) => `${API}${phasePath(phaseId)}`;

const TOURNAMENT: TpTournament = {
  id: 18442,
  name: 'Säsong 30',
  ruleSet: 25,
  phases: [
    { id: 31255, order: 1, roundName: 'MATCHDAY' },
    { id: 34100, order: 2, roundName: 'DAY' },
  ],
  categoryIds: [22308],
};

function fixture(id: number, round: number, playedDate?: Date) {
  return {
    id: String(id),
    round,
    homeTeamTpId: String(id * 10),
    awayTeamTpId: String(id * 10 + 1),
    playedDate,
    scheduledDate: undefined,
    winner: 'home' as const,
  };
}

/** One parsed page with both its lists present. */
function page(overrides: Partial<TpPhaseFixtures>): TpPhaseFixtures {
  return {
    currentRound: undefined,
    roundNumbers: [],
    roundsListed: true,
    matchesListed: true,
    fixtures: [],
    ...overrides,
  };
}

/**
 * Canned parsed pages, keyed by the URL the raw body came from: the request
 * fetch mock answers every request with its own URL, so the parser mock can
 * look the canned page up by it.
 */
const PAGES = new Map<string, TpPhaseFixtures>([
  [
    phaseUrl(31255),
    page({
      currentRound: 2,
      roundNumbers: [1, 2],
      fixtures: [fixture(2, 2, new Date('2026-02-01'))],
    }),
  ],
  [
    `${phaseUrl(31255)}&round=1`,
    page({
      currentRound: 2,
      roundNumbers: [1, 2],
      fixtures: [fixture(1, 1, new Date('2026-01-10'))],
    }),
  ],
  [phaseUrl(34100), page({ roundNumbers: [1], fixtures: [fixture(3, 1)] })],
  [
    `${phaseUrl(34100)}&round=1`,
    page({ roundNumbers: [1], fixtures: [fixture(3, 1)] }),
  ],
]);

const EXPECTED_BRACKET = {
  tournament: TOURNAMENT,
  matches: [
    {
      id: '2',
      phaseOrder: 1,
      round: 2,
      homeTeamTpId: '20',
      awayTeamTpId: '21',
      winner: 'home',
    },
    {
      id: '1',
      phaseOrder: 1,
      round: 1,
      homeTeamTpId: '10',
      awayTeamTpId: '11',
      winner: 'home',
    },
    {
      id: '3',
      phaseOrder: 2,
      round: 1,
      homeTeamTpId: '30',
      awayTeamTpId: '31',
      winner: 'home',
    },
  ],
  unplayedMatches: [],
  playedDates: [new Date('2026-02-01'), new Date('2026-01-10')],
  complete: true,
  stagesUncertain: false,
  fetchStartedAt: expect.any(Date) as Date,
};

describe('TpBracketFetchService', () => {
  let service: TpBracketFetchService;
  let requestFetch: MockProxy<TpRequestFetchService>;
  let fetcher: MockProxy<TpFetcherService>;
  let session: MockProxy<TpFetchSession>;
  let tournamentParser: MockProxy<TournamentParserService>;
  let phaseParser: MockProxy<PhaseFixturesParserService>;
  let errors: ImportError[];

  beforeEach(async () => {
    requestFetch = mock<TpRequestFetchService>();
    const baseUrls = mock<TpBaseUrls>();
    baseUrls.getBackendBaseUrl.mockReturnValue(API);
    baseUrls.getFrontendBaseUrl.mockReturnValue(
      'https://tp.example/blood-bowl/',
    );
    requestFetch.baseUrls.mockReturnValue(baseUrls);
    requestFetch.fetch.mockImplementation(({ request }) =>
      Promise.resolve({ content: request.url }),
    );
    fetcher = mock<TpFetcherService>();
    session = mock<TpFetchSession>();
    fetcher.createSession.mockReturnValue(session);
    tournamentParser = mock<TournamentParserService>();
    tournamentParser.parse.mockReturnValue(TOURNAMENT);
    phaseParser = mock<PhaseFixturesParserService>();
    phaseParser.parse.mockImplementation((body) => {
      const page = PAGES.get(body as string);
      if (page === undefined) {
        throw new Error(`no canned page for ${String(body)}`);
      }
      return page;
    });
    errors = [];
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpBracketFetchService,
        { provide: TpRequestFetchService, useValue: requestFetch },
        { provide: TpFetcherService, useValue: fetcher },
        TpTournamentPathsService,
        { provide: TournamentParserService, useValue: tournamentParser },
        { provide: PhaseFixturesParserService, useValue: phaseParser },
        ImportResultService,
        UpsertRecorderService,
        TpMatchNameService,
      ],
    }).compile();
    service = moduleRef.get(TpBracketFetchService);
  });

  it('fetches the tournament and every round of every phase through one visit, with the scores page as referer', async () => {
    const bracket = await service.fetchBracket({
      tournamentSlug: 's30',
      errors,
    });

    const calls = requestFetch.fetch.mock.calls.map(([o]) => o);
    expect(calls.map((o) => [o.request.url, o.request.referer])).toEqual([
      [`${API}tournament/s30`, SCORES],
      [phaseUrl(31255), SCORES],
      [`${phaseUrl(31255)}&round=1`, SCORES],
      [phaseUrl(34100), SCORES],
      [`${phaseUrl(34100)}&round=1`, SCORES],
    ]);
    expect(calls.map((o) => o.what)).toEqual([
      'TP tournament s30',
      'TP phase 31255 of tournament s30',
      'TP round 1 of phase 31255 of tournament s30',
      'TP phase 34100 of tournament s30',
      'TP round 1 of phase 34100 of tournament s30',
    ]);
    for (const o of calls) {
      expect(o.session).toBe(session);
      expect(o.item).toEqual({ tournamentSlug: 's30', path: o.request.path });
      expect(o.errors).toBe(errors);
    }
    expect(fetcher.createSession).toHaveBeenCalledTimes(1);
    expect(bracket).toEqual(EXPECTED_BRACKET);
    expect(errors).toEqual([]);
  });

  it('fetches through the given session instead of starting one', async () => {
    const given = mock<TpFetchSession>();

    await service.fetchBracket({
      tournamentSlug: 's30',
      errors,
      session: given,
    });

    expect(fetcher.createSession).not.toHaveBeenCalled();
    for (const [o] of requestFetch.fetch.mock.calls) {
      expect(o.session).toBe(given);
    }
  });

  it('yields nothing, fetching no further, when a request fails', async () => {
    requestFetch.fetch.mockImplementation(({ request }) =>
      Promise.resolve(
        request.url === phaseUrl(34100) ? undefined : { content: request.url },
      ),
    );

    await expect(
      service.fetchBracket({ tournamentSlug: 's30', errors }),
    ).resolves.toBeUndefined();
    expect(requestFetch.fetch.mock.calls.at(-1)?.[0].request.url).toBe(
      phaseUrl(34100),
    );
  });

  it('records one error and yields nothing when the tournament does not parse', async () => {
    tournamentParser.parse.mockImplementation(() => {
      throw new Error('name: Required');
    });

    await expect(
      service.fetchBracket({ tournamentSlug: 's30', errors }),
    ).resolves.toBeUndefined();
    expect(errors).toEqual([
      {
        item: { tournamentSlug: 's30', path: 'tournament/s30' },
        message: 'Could not parse TP tournament s30: name: Required',
      },
    ]);
    expect(phaseParser.parse).not.toHaveBeenCalled();
  });

  it('names the round when one round of a phase does not parse', async () => {
    phaseParser.parse.mockImplementation((body) => {
      if (body === `${phaseUrl(31255)}&round=1`) {
        throw new Error('bad round');
      }
      return PAGES.get(body as string) as TpPhaseFixtures;
    });

    await expect(
      service.fetchBracket({ tournamentSlug: 's30', errors }),
    ).resolves.toBeUndefined();
    expect(errors[0]?.message).toBe(
      'Could not parse TP round 1 of phase 31255 of tournament s30: bad round',
    );
  });

  it('lets a TP block stop the import at once', async () => {
    const blocked = new TpBlockedError(new Date('2026-09-29T12:05:00Z'));
    requestFetch.fetch.mockRejectedValue(blocked);

    await expect(
      service.fetchBracket({ tournamentSlug: 's30', errors }),
    ).rejects.toBe(blocked);
    expect(requestFetch.fetch).toHaveBeenCalledTimes(1);
  });

  it('lists the matches without a result as unplayed, named and dated by the fixture lists, and dates the competition by their schedule too', async () => {
    const scheduledDate = new Date('2027-01-05T19:00:00Z');
    const unplayed = (id: number, date?: Date) => ({
      ...fixture(id, 2),
      winner: undefined,
      scheduledDate: date,
    });
    phaseParser.parse.mockImplementation((body) =>
      page({
        currentRound: 2,
        roundNumbers: [2],
        fixtures:
          body === phaseUrl(31255)
            ? [
                fixture(1, 2, new Date('2026-01-10')),
                unplayed(4, scheduledDate),
                unplayed(5),
              ]
            : [unplayed(6)],
      }),
    );

    const bracket = await service.fetchBracket({
      tournamentSlug: 's30',
      errors,
    });

    expect(bracket?.unplayedMatches).toEqual([
      {
        id: '4',
        name: 'Matchday 2',
        phaseOrder: 1,
        homeTeamTpId: '40',
        awayTeamTpId: '41',
        scheduledDate,
      },
      {
        id: '5',
        name: 'Matchday 2',
        phaseOrder: 1,
        homeTeamTpId: '50',
        awayTeamTpId: '51',
      },
      {
        id: '6',
        name: 'Day 2',
        phaseOrder: 2,
        homeTeamTpId: '60',
        awayTeamTpId: '61',
      },
    ]);
    expect(bracket?.matches.map((match) => match.id)).toEqual([
      '1',
      '4',
      '5',
      '6',
    ]);
    expect(bracket?.playedDates).toEqual([
      new Date('2026-01-10'),
      scheduledDate,
    ]);
  });

  it('does not list a match as unplayed when a later page shows its result', async () => {
    phaseParser.parse.mockImplementation((body) =>
      page({
        currentRound: 2,
        roundNumbers: [1, 2],
        fixtures: [
          body === phaseUrl(31255)
            ? { ...fixture(1, 2), winner: undefined }
            : fixture(1, 2, new Date('2026-01-10')),
        ],
      }),
    );

    const bracket = await service.fetchBracket({
      tournamentSlug: 's30',
      errors,
    });

    expect(bracket?.unplayedMatches).toEqual([]);
  });

  describe('completeness', () => {
    const fetchComplete = async () => {
      const bracket = await service.fetchBracket({
        tournamentSlug: 's30',
        errors,
      });
      return bracket?.complete;
    };

    it('is complete when every list is present, even an empty one', async () => {
      phaseParser.parse.mockReturnValue(page({}));

      await expect(fetchComplete()).resolves.toBe(true);
    });

    it('is incomplete when the tournament lists no phase', async () => {
      tournamentParser.parse.mockReturnValue({ ...TOURNAMENT, phases: [] });

      await expect(fetchComplete()).resolves.toBe(false);
    });

    it('is incomplete when one phase has no rounds list', async () => {
      phaseParser.parse.mockImplementation((body) =>
        page({ roundsListed: body !== phaseUrl(31255) }),
      );

      await expect(fetchComplete()).resolves.toBe(false);
    });

    it('is incomplete when one round has no matches list, but still lists the rest', async () => {
      phaseParser.parse.mockImplementation((body) =>
        body === `${phaseUrl(31255)}&round=1`
          ? page({ matchesListed: false })
          : (PAGES.get(body as string) as TpPhaseFixtures),
      );

      const bracket = await service.fetchBracket({
        tournamentSlug: 's30',
        errors,
      });

      expect(bracket?.complete).toBe(false);
      expect(bracket?.matches.map((match) => match.id)).toEqual(['2', '3']);
      expect(errors).toEqual([]);
    });

    it('ignores a missing rounds list on a page requested by its round', async () => {
      phaseParser.parse.mockImplementation((body) => ({
        ...(PAGES.get(body as string) as TpPhaseFixtures),
        roundsListed: !String(body).includes('&round='),
      }));

      await expect(fetchComplete()).resolves.toBe(true);
    });
  });

  describe('stagesUncertain', () => {
    const FIRST = 34100;
    const LAST = 34200;

    /** Fetches a main phase and two playoff phases showing the given pages. */
    const fetchUncertain = async (pages: Record<string, TpPhaseFixtures>) => {
      tournamentParser.parse.mockReturnValue({
        ...TOURNAMENT,
        phases: [
          ...TOURNAMENT.phases,
          { id: LAST, order: 3, roundName: 'DAY' },
        ],
      });
      phaseParser.parse.mockImplementation(
        (body) => pages[body as string] ?? page({}),
      );
      const bracket = await service.fetchBracket({
        tournamentSlug: 's30',
        errors,
      });
      expect(errors).toEqual([]);
      return bracket?.stagesUncertain;
    };
    const unlisted = (round?: number) =>
      page({
        currentRound: round,
        roundNumbers: round === undefined ? [] : [round],
        matchesListed: false,
      });
    const listed = (id: number, round: number) =>
      page({
        currentRound: round,
        roundNumbers: [round],
        fixtures: [fixture(id, round)],
      });

    it('is false when every list is present', async () => {
      await expect(
        fetchUncertain({
          [phaseUrl(FIRST)]: listed(1, 1),
          [phaseUrl(LAST)]: listed(2, 1),
        }),
      ).resolves.toBe(false);
    });

    it('is true when a round without a matches list precedes a listed match of its phase', async () => {
      await expect(
        fetchUncertain({
          [phaseUrl(FIRST)]: page({
            currentRound: 2,
            roundNumbers: [1, 2],
            fixtures: [fixture(1, 2)],
          }),
          [`${phaseUrl(FIRST)}&round=1`]: page({ matchesListed: false }),
        }),
      ).resolves.toBe(true);
    });

    it('is false when the round without a matches list follows every listed match', async () => {
      await expect(
        fetchUncertain({
          [phaseUrl(FIRST)]: page({
            currentRound: 1,
            roundNumbers: [1, 2],
            fixtures: [fixture(1, 1)],
          }),
          [`${phaseUrl(FIRST)}&round=2`]: page({ matchesListed: false }),
        }),
      ).resolves.toBe(false);
    });

    it('is true when a round without a matches list precedes a listed match of a later phase with a lower round', async () => {
      await expect(
        fetchUncertain({
          [phaseUrl(FIRST)]: unlisted(2),
          [phaseUrl(LAST)]: listed(1, 1),
        }),
      ).resolves.toBe(true);
    });

    it('is true when a phase lists a match but no rounds', async () => {
      await expect(
        fetchUncertain({
          [phaseUrl(FIRST)]: page({
            currentRound: 1,
            roundsListed: false,
            fixtures: [fixture(1, 1)],
          }),
        }),
      ).resolves.toBe(true);
    });

    it('is true when a phase without a rounds list precedes a listed match', async () => {
      await expect(
        fetchUncertain({
          [phaseUrl(FIRST)]: page({ currentRound: 5, roundsListed: false }),
          [phaseUrl(LAST)]: listed(1, 1),
        }),
      ).resolves.toBe(true);
    });

    it('places a page without a matches list or a round at the start of its phase', async () => {
      await expect(
        fetchUncertain({
          [phaseUrl(FIRST)]: unlisted(),
          [phaseUrl(LAST)]: listed(1, 1),
        }),
      ).resolves.toBe(true);
    });

    it('is false when an undrawn phase follows every listed match', async () => {
      await expect(
        fetchUncertain({
          [phaseUrl(FIRST)]: listed(1, 1),
          [phaseUrl(LAST)]: page({ roundsListed: false, matchesListed: false }),
        }),
      ).resolves.toBe(false);
    });

    it('is true when a round yielding no fixtures precedes a listed match', async () => {
      await expect(
        fetchUncertain({
          [phaseUrl(FIRST)]: page({
            currentRound: 2,
            roundNumbers: [1, 2],
            fixtures: [fixture(1, 2)],
          }),
          [`${phaseUrl(FIRST)}&round=1`]: page({}),
          [phaseUrl(LAST)]: listed(2, 1),
        }),
      ).resolves.toBe(true);
    });

    it('is true when a phase with no fixtures at all precedes a listed match', async () => {
      await expect(
        fetchUncertain({ [phaseUrl(LAST)]: listed(1, 1) }),
      ).resolves.toBe(true);
    });

    it('is false when the last round and the last phase are not drawn yet', async () => {
      await expect(
        fetchUncertain({
          [phaseUrl(FIRST)]: page({
            currentRound: 1,
            roundNumbers: [1, 2],
            fixtures: [fixture(1, 1)],
          }),
          [`${phaseUrl(FIRST)}&round=2`]: page({}),
        }),
      ).resolves.toBe(false);
    });

    it('is false when a response naming no round is empty but the rounds of its phase list matches', async () => {
      await expect(
        fetchUncertain({
          [phaseUrl(FIRST)]: page({ roundNumbers: [1] }),
          [`${phaseUrl(FIRST)}&round=1`]: listed(1, 1),
        }),
      ).resolves.toBe(false);
    });

    it('is false when only the main phase is incomplete', async () => {
      await expect(
        fetchUncertain({
          [phaseUrl(31255)]: page({
            roundsListed: false,
            matchesListed: false,
          }),
          [phaseUrl(FIRST)]: listed(1, 1),
        }),
      ).resolves.toBe(false);
    });

    it('is false when only main-phase matches are listed', async () => {
      await expect(
        fetchUncertain({
          [phaseUrl(31255)]: listed(1, 1),
          [phaseUrl(FIRST)]: unlisted(1),
        }),
      ).resolves.toBe(false);
    });
  });

  describe('fetchStartedAt', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('is the time before the first request', async () => {
      const start = new Date('2026-12-22T10:00:00Z');
      vi.useFakeTimers({ toFake: ['Date'], now: start });
      requestFetch.fetch.mockImplementation(({ request }) => {
        vi.setSystemTime(Date.now() + 1000);
        return Promise.resolve({ content: request.url });
      });

      const bracket = await service.fetchBracket({
        tournamentSlug: 's30',
        errors,
      });

      expect(bracket?.fetchStartedAt).toEqual(start);
    });
  });
});

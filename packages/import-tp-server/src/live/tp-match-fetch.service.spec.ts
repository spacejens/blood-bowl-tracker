import type { ImportError } from '@blood-bowl-tracker/api-contract';
import { ImportResultService } from '@blood-bowl-tracker/import-shared';
import { MatchParserService } from '@blood-bowl-tracker/parse-tp';
import type { TpFetchSession } from '@blood-bowl-tracker/scrape-tp';
import { TpBlockedError } from '@blood-bowl-tracker/scrape-tp';
import type { TpBaseUrls } from '@blood-bowl-tracker/tp-paths';
import {
  TpMatchPathsService,
  TpUuidSpellingService,
} from '@blood-bowl-tracker/tp-paths';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { tpMatch } from '../match/tp-match.test-helpers';
import { TpFetchCache } from './tp-fetch-cache';
import { TpMatchFetchService } from './tp-match-fetch.service';
import { TpRequestFetchService } from './tp-request-fetch.service';

describe('TpMatchFetchService', () => {
  let service: TpMatchFetchService;
  let requestFetch: MockProxy<TpRequestFetchService>;
  let parser: MockProxy<MatchParserService>;
  let errors: ImportError[];

  beforeEach(async () => {
    requestFetch = mock<TpRequestFetchService>();
    const baseUrls = mock<TpBaseUrls>();
    baseUrls.getBackendBaseUrl.mockReturnValue('https://tp.example/api/');
    baseUrls.getFrontendBaseUrl.mockReturnValue(
      'https://tp.example/blood-bowl/',
    );
    requestFetch.baseUrls.mockReturnValue(baseUrls);
    parser = mock<MatchParserService>();
    errors = [];
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpMatchFetchService,
        { provide: TpRequestFetchService, useValue: requestFetch },
        // Pure path formatting, passed real so these tests
        // assert on the actual URLs requested.
        TpMatchPathsService,
        TpUuidSpellingService,
        { provide: MatchParserService, useValue: parser },
        ImportResultService,
      ],
    }).compile();
    service = moduleRef.get(TpMatchFetchService);
  });

  it('requests the match with its page as referer and returns it parsed', async () => {
    const body = { raw: true };
    requestFetch.fetch.mockResolvedValue({ content: body });
    parser.parse.mockReturnValue(tpMatch());

    const match = await service.fetchMatch({
      matchId: '662796',
      tournamentSlug: 's30',
      errors,
    });

    expect(match).toEqual(tpMatch());
    expect(requestFetch.fetch).toHaveBeenCalledWith({
      request: {
        path: 'match/662796',
        url: 'https://tp.example/api/match/662796',
        referer: 'https://tp.example/blood-bowl/s30/match/662796',
      },
      what: 'TP match 662796',
      item: { matchId: '662796' },
      errors,
      session: undefined,
    });
    expect(parser.parse).toHaveBeenCalledWith(body);
    expect(errors).toEqual([]);
  });

  it('passes the given session on', async () => {
    const given = mock<TpFetchSession>();
    requestFetch.fetch.mockResolvedValue({ content: {} });
    parser.parse.mockReturnValue(tpMatch());

    await service.fetchMatch({
      matchId: '662796',
      tournamentSlug: 's30',
      errors,
      session: given,
    });

    expect(requestFetch.fetch.mock.calls[0]?.[0].session).toBe(given);
  });

  it('yields undefined without parsing when the fetch fails', async () => {
    requestFetch.fetch.mockResolvedValue(undefined);

    await expect(
      service.fetchMatch({ matchId: '662796', tournamentSlug: 's30', errors }),
    ).resolves.toBeUndefined();
    expect(parser.parse).not.toHaveBeenCalled();
  });

  it('records one error and returns undefined when the response does not parse', async () => {
    requestFetch.fetch.mockResolvedValue({ content: {} });
    parser.parse.mockImplementation(() => {
      throw new Error('matchId: Required');
    });

    await expect(
      service.fetchMatch({ matchId: '662796', tournamentSlug: 's30', errors }),
    ).resolves.toBeUndefined();
    expect(errors).toEqual([
      {
        item: { matchId: '662796' },
        message: 'Could not parse TP match 662796: matchId: Required',
      },
    ]);
  });

  it('stringifies a non-Error parse failure', async () => {
    requestFetch.fetch.mockResolvedValue({ content: {} });
    parser.parse.mockImplementation(() => {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw 'bad shape';
    });

    await service.fetchMatch({ matchId: '1', tournamentSlug: 's30', errors });

    expect(errors[0]?.message).toBe('Could not parse TP match 1: bad shape');
  });

  it('lets a TP block stop the import', async () => {
    const blocked = new TpBlockedError(new Date('2026-09-29T12:05:00Z'));
    requestFetch.fetch.mockRejectedValue(blocked);

    await expect(
      service.fetchMatch({ matchId: '662796', tournamentSlug: 's30', errors }),
    ).rejects.toBe(blocked);
    expect(parser.parse).not.toHaveBeenCalled();
  });

  describe("with the run's fetch cache", () => {
    let fetchCache: TpFetchCache;

    beforeEach(() => {
      fetchCache = new TpFetchCache();
    });

    it('returns a match already cached in this run without a request', async () => {
      const cached = tpMatch();
      fetchCache.matches.set('662796', cached);

      const match = await service.fetchMatch({
        matchId: '662796',
        tournamentSlug: 's30',
        errors,
        fetchCache,
      });

      expect(match).toBe(cached);
      expect(requestFetch.fetch).not.toHaveBeenCalled();
      expect(parser.parse).not.toHaveBeenCalled();
    });

    it('caches a fetched match, so the next fetch in the run makes no request', async () => {
      requestFetch.fetch.mockResolvedValue({ content: { raw: true } });
      parser.parse.mockReturnValue(tpMatch());
      const options = {
        matchId: '662796',
        tournamentSlug: 's30',
        errors,
        fetchCache,
      };

      const first = await service.fetchMatch(options);
      const second = await service.fetchMatch(options);

      expect(requestFetch.fetch).toHaveBeenCalledTimes(1);
      expect(second).toBe(first);
      expect(fetchCache.matches.get('662796')).toBe(first);
    });

    it('caches no match without a recorded result, so it is fetched again', async () => {
      requestFetch.fetch.mockResolvedValue({ content: {} });
      parser.parse.mockReturnValue(tpMatch({ winner: undefined }));
      const options = {
        matchId: '662796',
        tournamentSlug: 's30',
        errors,
        fetchCache,
      };

      await service.fetchMatch(options);
      await service.fetchMatch(options);

      expect(requestFetch.fetch).toHaveBeenCalledTimes(2);
      expect(fetchCache.matches.size).toBe(0);
    });

    it('caches nothing when the fetch fails', async () => {
      requestFetch.fetch.mockResolvedValue(undefined);

      await service.fetchMatch({
        matchId: '662796',
        tournamentSlug: 's30',
        errors,
        fetchCache,
      });

      expect(fetchCache.matches.size).toBe(0);
    });

    it('caches nothing when the response does not parse', async () => {
      requestFetch.fetch.mockResolvedValue({ content: {} });
      parser.parse.mockImplementation(() => {
        throw new Error('bad match');
      });

      await service.fetchMatch({
        matchId: '662796',
        tournamentSlug: 's30',
        errors,
        fetchCache,
      });

      expect(fetchCache.matches.size).toBe(0);
    });

    it('caches nothing on a TP block', async () => {
      requestFetch.fetch.mockRejectedValue(
        new TpBlockedError(new Date('2026-09-29T12:05:00Z')),
      );

      await expect(
        service.fetchMatch({
          matchId: '662796',
          tournamentSlug: 's30',
          errors,
          fetchCache,
        }),
      ).rejects.toBeInstanceOf(TpBlockedError);
      expect(fetchCache.matches.size).toBe(0);
    });
  });
});

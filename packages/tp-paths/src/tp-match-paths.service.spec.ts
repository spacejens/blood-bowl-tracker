import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { TpMatchPathsService } from './tp-match-paths.service';
import type { TpBaseUrls } from './tp-request';
import { TpUuidSpellingService } from './tp-uuid-spelling.service';

describe('TpMatchPathsService', () => {
  let paths: TpMatchPathsService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      // The spelling service is pure and dependency-free, so passed real.
      providers: [TpMatchPathsService, TpUuidSpellingService],
    }).compile();
    paths = moduleRef.get(TpMatchPathsService);
  });

  it("builds a match's page path under its tournament", () => {
    expect(paths.frontendPath('s30', 576264)).toBe('s30/match/576264');
  });

  describe('matchFrontendPath', () => {
    it('extracts a UUID match id from a match page path', () => {
      expect(
        paths.matchFrontendPath(
          'ogretoberfest-14/match/400a295c-6de6-4f14-bea8-422dfd85cf4e',
        ),
      ).toEqual({
        tournamentSlug: 'ogretoberfest-14',
        matchId: '400a295c-6de6-4f14-bea8-422dfd85cf4e',
      });
    });

    it('accepts a large integer id as written', () => {
      expect(paths.matchFrontendPath('s30/match/99999999999999999999')).toEqual(
        { tournamentSlug: 's30', matchId: '99999999999999999999' },
      );
    });

    it("extracts the tournament slug and match id from a match's page path", () => {
      expect(paths.matchFrontendPath('s30/match/576264')).toEqual({
        tournamentSlug: 's30',
        matchId: '576264',
      });
    });

    it('hyphenates a UUID match id written without hyphens', () => {
      expect(
        paths.matchFrontendPath('s30/match/400a295c6de64f14bea8422dfd85cf4e'),
      ).toEqual({
        tournamentSlug: 's30',
        matchId: '400a295c-6de6-4f14-bea8-422dfd85cf4e',
      });
    });

    it('round-trips its own frontendPath', () => {
      expect(
        paths.matchFrontendPath(paths.frontendPath('nordic-cup', 7)),
      ).toEqual({ tournamentSlug: 'nordic-cup', matchId: '7' });
    });

    it.each([
      ['a non-numeric id', 's30/match/abc'],
      ['a zero id', 's30/match/0'],
      ['a leading-zero id', 's30/match/0576264'],
      ['an upper-case UUID', 's30/match/400A295C-6DE6-4F14-BEA8-422DFD85CF4E'],
      ['31 hex digits', 's30/match/400a295c6de64f14bea8422dfd85cf4'],
      ['33 hex digits', 's30/match/400a295c6de64f14bea8422dfd85cf4ee'],
      [
        'an upper-case UUID without hyphens',
        's30/match/400A295C6DE64F14BEA8422DFD85CF4E',
      ],
      [
        'a partly hyphenated UUID',
        's30/match/400a295c-6de64f14bea8422dfd85cf4e',
      ],
      ['a truncated UUID', 's30/match/400a295c-6de6-4f14-bea8'],
      ['a missing id', 's30/match'],
      ['an empty id', 's30/match/'],
      ['a missing slug', 'match/576264'],
      ['an empty slug', '/match/576264'],
      ['an extra segment', 's30/match/576264/extra'],
      ['a differently-cased marker', 's30/Match/576264'],
      ['a different marker', 's30/matches/576264'],
      ['a prefix before the slug', 'a/s30/match/576264'],
      ['an empty path', ''],
    ])('does not match %s', (_label, path) => {
      expect(paths.matchFrontendPath(path)).toBeUndefined();
    });
  });

  describe('pageUrl', () => {
    const BASE = 'https://tp.example/blood-bowl/';
    const UUID = '400a295c-6de6-4f14-bea8-422dfd85cf4e';

    it("builds a UUID match's page URL under its tournament", () => {
      expect(paths.pageUrl(BASE, 's30', UUID)).toBe(
        `https://tp.example/blood-bowl/s30/match/${UUID}`,
      );
    });

    it.each([
      ['a numeric match id', 's30', '576264'],
      ['an upper-case UUID', 's30', UUID.toUpperCase()],
      ['a UUID with extra text', 's30', `${UUID}/x`],
      ['an empty match id', 's30', ''],
      ['a numeric tournament id', '12345', UUID],
      ['an empty slug', '', UUID],
      ['a slug with a slash', 's30/scores', UUID],
    ])('builds none for %s', (_label, slug, matchId) => {
      expect(paths.pageUrl(BASE, slug, matchId)).toBeUndefined();
    });
  });

  it("builds a match's request, sent from its page under its tournament", () => {
    const baseUrls: TpBaseUrls = {
      getBackendBaseUrl: () => 'https://tp.example/api/',
      getFrontendBaseUrl: () => 'https://tp.example/blood-bowl/',
    };

    expect(paths.request(baseUrls, 's30', 576264)).toEqual({
      path: 'match/576264',
      url: 'https://tp.example/api/match/576264',
      referer: 'https://tp.example/blood-bowl/s30/match/576264',
    });
  });
});

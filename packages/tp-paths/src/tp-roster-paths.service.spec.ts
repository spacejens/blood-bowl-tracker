import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import type { TpBaseUrls } from './tp-request';
import { TpRosterPathsService } from './tp-roster-paths.service';

describe('TpRosterPathsService', () => {
  let paths: TpRosterPathsService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [TpRosterPathsService],
    }).compile();
    paths = moduleRef.get(TpRosterPathsService);
  });

  it("builds a roster's frontend page path", () => {
    expect(paths.frontendPath(163386)).toBe('roster/163386');
  });

  describe('matchFrontendPath', () => {
    it("extracts the roster id from a roster's page path", () => {
      expect(paths.matchFrontendPath('roster/163386')).toBe('163386');
    });

    it("extracts a UUID roster id from a roster's page path", () => {
      expect(
        paths.matchFrontendPath('roster/bdc37d92-e867-4968-b3aa-ced1ff984414'),
      ).toBe('bdc37d92-e867-4968-b3aa-ced1ff984414');
    });

    it('accepts a large integer id as written', () => {
      expect(paths.matchFrontendPath('roster/99999999999999999999')).toBe(
        '99999999999999999999',
      );
    });

    it('round-trips its own frontendPath', () => {
      expect(paths.matchFrontendPath(paths.frontendPath(42))).toBe('42');
    });

    it.each([
      ['a non-numeric id', 'roster/abc'],
      ['a zero id', 'roster/0'],
      ['a leading-zero id', 'roster/0123'],
      ['a negative id', 'roster/-5'],
      ['an upper-case UUID', 'roster/BDC37D92-E867-4968-B3AA-CED1FF984414'],
      ['a UUID without hyphens', 'roster/bdc37d92e8674968b3aaced1ff984414'],
      ['a truncated UUID', 'roster/bdc37d92-e867-4968-b3aa'],
      ['a missing id', 'roster'],
      ['an empty id', 'roster/'],
      ['an extra segment', 'roster/163386/extra'],
      ['a different first segment', 'rosters/163386'],
      ['a differently-cased first segment', 'Roster/163386'],
      ['a prefix before the roster segment', 'a/roster/163386'],
      ['an empty path', ''],
    ])('does not match %s', (_label, path) => {
      expect(paths.matchFrontendPath(path)).toBeUndefined();
    });
  });

  it("builds a roster's request, sent from its roster page", () => {
    const baseUrls: TpBaseUrls = {
      getBackendBaseUrl: () => 'https://tp.example/api/',
      getFrontendBaseUrl: () => 'https://tp.example/blood-bowl/',
    };

    expect(paths.request(baseUrls, 163386)).toEqual({
      path: 'rosters/163386',
      url: 'https://tp.example/api/rosters/163386',
      referer: 'https://tp.example/blood-bowl/roster/163386',
    });
  });

  describe('pageUrl', () => {
    const BASE = 'https://tp.example/blood-bowl/';

    it("builds a UUID roster's page URL", () => {
      expect(paths.pageUrl(BASE, 'bdc37d92-e867-4968-b3aa-ced1ff984414')).toBe(
        'https://tp.example/blood-bowl/roster/bdc37d92-e867-4968-b3aa-ced1ff984414',
      );
    });

    it.each([
      ['a numeric id', '163386'],
      ['an upper-case UUID', 'BDC37D92-E867-4968-B3AA-CED1FF984414'],
      ['a UUID without hyphens', 'bdc37d92e8674968b3aaced1ff984414'],
      ['a UUID with extra text', 'bdc37d92-e867-4968-b3aa-ced1ff984414/x'],
      ['an empty id', ''],
    ])('builds none for %s', (_label, id) => {
      expect(paths.pageUrl(BASE, id)).toBeUndefined();
    });
  });
});

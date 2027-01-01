import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { TpMatchPathsService } from './tp-match-paths.service';
import { TpOfficialTeamsPathsService } from './tp-official-teams-paths.service';
import { TpPageClassifierService } from './tp-page-classifier.service';
import { TpRosterPathsService } from './tp-roster-paths.service';
import { TpTournamentPathsService } from './tp-tournament-paths.service';
import { TpUuidSpellingService } from './tp-uuid-spelling.service';

// The path services are passed real, with the spelling service two of them
// use: all are pure (no I/O, no external state), so there is no behavior to
// drift from, and passing them real is what verifies the classifier's
// ordering and reserved-segment guard against the real shapes.
describe('TpPageClassifierService', () => {
  const BASE = 'https://tourplay.net/en/blood-bowl/';
  let classifier: TpPageClassifierService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpPageClassifierService,
        TpMatchPathsService,
        TpOfficialTeamsPathsService,
        TpRosterPathsService,
        TpTournamentPathsService,
        TpUuidSpellingService,
      ],
    }).compile();
    classifier = moduleRef.get(TpPageClassifierService);
  });

  describe('recognized pages', () => {
    it('classifies a roster page', () => {
      expect(classifier.classify(`${BASE}roster/163386`, BASE)).toEqual({
        kind: 'roster',
        rosterId: '163386',
      });
    });

    it('classifies a UUID roster page', () => {
      expect(
        classifier.classify(
          `${BASE}roster/bdc37d92-e867-4968-b3aa-ced1ff984414`,
          BASE,
        ),
      ).toEqual({
        kind: 'roster',
        rosterId: 'bdc37d92-e867-4968-b3aa-ced1ff984414',
      });
    });

    it('classifies a roster page whose UUID has no hyphens', () => {
      expect(
        classifier.classify(
          `${BASE}roster/2fcc344e9a184cd49e01b588726f23ea`,
          BASE,
        ),
      ).toEqual({
        kind: 'roster',
        rosterId: '2fcc344e-9a18-4cd4-9e01-b588726f23ea',
      });
    });

    it('classifies a match page whose UUID has no hyphens', () => {
      expect(
        classifier.classify(
          `${BASE}ogretoberfest-14/match/400a295c6de64f14bea8422dfd85cf4e`,
          BASE,
        ),
      ).toEqual({
        kind: 'match',
        tournamentSlug: 'ogretoberfest-14',
        matchId: '400a295c-6de6-4f14-bea8-422dfd85cf4e',
      });
    });

    it('classifies a UUID match page', () => {
      expect(
        classifier.classify(
          `${BASE}ogretoberfest-14/match/400a295c-6de6-4f14-bea8-422dfd85cf4e`,
          BASE,
        ),
      ).toEqual({
        kind: 'match',
        tournamentSlug: 'ogretoberfest-14',
        matchId: '400a295c-6de6-4f14-bea8-422dfd85cf4e',
      });
    });

    it('classifies the official teams page', () => {
      expect(classifier.classify(`${BASE}teams`, BASE)).toEqual({
        kind: 'officialTeams',
      });
    });

    it('classifies a match page', () => {
      expect(classifier.classify(`${BASE}s30/match/576264`, BASE)).toEqual({
        kind: 'match',
        tournamentSlug: 's30',
        matchId: '576264',
      });
    });

    it("classifies a competition's bare page", () => {
      expect(classifier.classify(`${BASE}s30`, BASE)).toEqual({
        kind: 'competition',
        tournamentSlug: 's30',
      });
    });

    it.each(['rules', 'news', 'scores/extra'])(
      "classifies a competition's %s page",
      (page) => {
        expect(classifier.classify(`${BASE}s30/${page}`, BASE)).toEqual({
          kind: 'competition',
          tournamentSlug: 's30',
        });
      },
    );

    it("classifies a competition's scores page", () => {
      expect(classifier.classify(`${BASE}s30/scores`, BASE)).toEqual({
        kind: 'competitionScores',
        tournamentSlug: 's30',
      });
    });

    it("classifies a competition's scores page given with a trailing slash and a query string", () => {
      expect(
        classifier.classify(`${BASE}s30/scores/?utm_source=x`, BASE),
      ).toEqual({ kind: 'competitionScores', tournamentSlug: 's30' });
    });
  });

  describe('URL normalization', () => {
    it('ignores a trailing slash', () => {
      expect(classifier.classify(`${BASE}roster/163386/`, BASE)).toEqual({
        kind: 'roster',
        rosterId: '163386',
      });
    });

    it('ignores several trailing slashes', () => {
      expect(classifier.classify(`${BASE}roster/163386//`, BASE)).toEqual({
        kind: 'roster',
        rosterId: '163386',
      });
    });

    it('ignores a query string and a fragment', () => {
      expect(
        classifier.classify(`${BASE}s30/match/576264?utm_source=x#top`, BASE),
      ).toEqual({ kind: 'match', tournamentSlug: 's30', matchId: '576264' });
    });

    it('accepts a base URL given without its trailing slash', () => {
      expect(
        classifier.classify(
          `${BASE}teams`,
          'https://tourplay.net/en/blood-bowl',
        ),
      ).toEqual({ kind: 'officialTeams' });
    });

    it("ignores the host's letter case", () => {
      expect(
        classifier.classify('https://TourPlay.net/en/blood-bowl/teams', BASE),
      ).toEqual({ kind: 'officialTeams' });
    });
  });

  describe('unknown', () => {
    it.each([
      ['a malformed URL', 'not a url'],
      ['an empty string', ''],
      ['a different host', 'https://example.com/en/blood-bowl/s30'],
      ['a different scheme', 'http://tourplay.net/en/blood-bowl/s30'],
      ['a different base path', 'https://tourplay.net/es/blood-bowl/s30'],
      [
        'a base path prefix without its separator',
        'https://tourplay.net/en/blood-bowlx/s30',
      ],
      ['the base URL itself', BASE],
      [
        'the base URL without its trailing slash',
        'https://tourplay.net/en/blood-bowl',
      ],
      ['a roster page with a non-numeric id', `${BASE}roster/abc`],
      ['a roster page with an id that is no id', `${BASE}roster/not-an-id`],
      ['a roster page with no id', `${BASE}roster`],
      ['the teams page with an extra segment', `${BASE}teams/25`],
      ['a match page with a non-numeric id', `${BASE}s30/match/abc`],
      ['a match page with no id', `${BASE}s30/match`],
      ['a match page with an extra segment', `${BASE}s30/match/576264/extra`],
      ['a path with an empty leading segment', `${BASE}/s30`],
      ['a scores page under a reserved roster segment', `${BASE}roster/scores`],
    ])('for %s', (_label, url) => {
      expect(classifier.classify(url, BASE)).toEqual({ kind: 'unknown' });
    });

    it('for a malformed base URL', () => {
      expect(classifier.classify(`${BASE}s30`, 'not a url')).toEqual({
        kind: 'unknown',
      });
    });
  });
});

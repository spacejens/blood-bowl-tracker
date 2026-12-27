import type { TpBracketMatch } from '@blood-bowl-tracker/api-contract';
import { TpPlayoffShapeService } from '@blood-bowl-tracker/import-shared';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import type { ClassifyTpMatchOptions } from './tp-match-category.service';
import { TpMatchCategoryService } from './tp-match-category.service';

/** A bracket match; only `id` is required, the rest default to a main-phase home win. */
function match(
  overrides: Partial<TpBracketMatch> & { id: string },
): TpBracketMatch {
  return {
    homeTeamTpId: '1',
    awayTeamTpId: '2',
    phaseOrder: 1,
    round: 1,
    winner: 'home',
    ...overrides,
  };
}

/**
 * The 6-match "qualifier -> semifinal -> final+bronze" shape seen in most real
 * season competitions (e.g. tloegbbl-major-season-25), reconstructed from real
 * fixture data by tracing team ids and scoreResume.winner across rounds (see
 * docs/import-tp/file-format-match.md for the evidence). Team ids: 1 v 2 and 3
 * v 4 in the qualifier; the qualifier winners (here, 1 and 3) advance to face
 * two new bye-seeded teams (5, 7) in the semifinal; the semifinal winners
 * (here, 1 and 5) meet in the final, and the semifinal losers (7 and 3) meet
 * in the bronze match.
 */
function sixMatchSeason(): TpBracketMatch[] {
  return [
    // Qualifier: order 2, round 1.
    match({
      id: '1',
      phaseOrder: 2,
      round: 1,
      homeTeamTpId: '1',
      awayTeamTpId: '2',
      winner: 'home', // 1 beats 2
    }),
    match({
      id: '2',
      phaseOrder: 2,
      round: 1,
      homeTeamTpId: '3',
      awayTeamTpId: '4',
      winner: 'home', // 3 beats 4
    }),
    // Semifinal: order 3, round 1.
    match({
      id: '3',
      phaseOrder: 3,
      round: 1,
      homeTeamTpId: '5',
      awayTeamTpId: '3',
      winner: 'home', // 5 beats 3
    }),
    match({
      id: '4',
      phaseOrder: 3,
      round: 1,
      homeTeamTpId: '1',
      awayTeamTpId: '7',
      winner: 'away', // 7 beats 1
    }),
    // Terminal: order 3, round 2 -- final (5 v 7, both semifinal winners) and
    // bronze (3 v 1, both semifinal losers).
    match({
      id: '5',
      phaseOrder: 3,
      round: 2,
      homeTeamTpId: '5',
      awayTeamTpId: '7',
      winner: 'home', // final: 5 beats 7
    }),
    match({
      id: '6',
      phaseOrder: 3,
      round: 2,
      homeTeamTpId: '3',
      awayTeamTpId: '1',
      winner: 'away', // bronze: 1 beats 3
    }),
  ];
}

/**
 * The "semifinal -> final+bronze" shape of a season with 4 playoff places,
 * which has no qualifier. No local fixture has it. Same team-id story as
 * {@link sixMatchSeason} minus the qualifier: teams 1, 3, 5, 7 go directly
 * into the semifinal.
 */
function fourMatchSeason(): TpBracketMatch[] {
  return [
    // Semifinal: order 2, round 2 (an arbitrary (order, round) pair, chosen
    // to prove the stage is found by sorted (order, round) position, not
    // fixed numbers).
    match({
      id: '1',
      phaseOrder: 2,
      round: 2,
      homeTeamTpId: '5',
      awayTeamTpId: '3',
      winner: 'home', // 5 beats 3
    }),
    match({
      id: '2',
      phaseOrder: 2,
      round: 2,
      homeTeamTpId: '1',
      awayTeamTpId: '7',
      winner: 'away', // 7 beats 1
    }),
    // Terminal: order 3, round 1.
    match({
      id: '3',
      phaseOrder: 3,
      round: 1,
      homeTeamTpId: '5',
      awayTeamTpId: '7',
      winner: 'home', // final: 5 beats 7
    }),
    match({
      id: '4',
      phaseOrder: 3,
      round: 1,
      homeTeamTpId: '3',
      awayTeamTpId: '1',
      winner: 'away', // bronze: 1 beats 3
    }),
  ];
}

/**
 * The real `tloegbbl-sasong-28` grouping: still the 6-match "qualifier ->
 * semifinal -> final+bronze" shape, but with the qualifier AND semifinal
 * both falling under `phaseOrder 2` (rounds 1 and 2) and the terminal stage
 * alone under `phaseOrder 3` (round 1) -- the reverse of every other
 * season's `(2,1)`/`(3,1)`/`(3,2)` grouping. Proves stages are found by
 * ascending `(phaseOrder, round)` position, not by phase-type/order numbers.
 * Same team-id story as {@link sixMatchSeason}.
 */
function sixMatchSeasonInvertedGrouping(): TpBracketMatch[] {
  return [
    // Qualifier: order 2, round 1.
    match({
      id: '1',
      phaseOrder: 2,
      round: 1,
      homeTeamTpId: '1',
      awayTeamTpId: '2',
      winner: 'home', // 1 beats 2
    }),
    match({
      id: '2',
      phaseOrder: 2,
      round: 1,
      homeTeamTpId: '3',
      awayTeamTpId: '4',
      winner: 'home', // 3 beats 4
    }),
    // Semifinal: order 2, round 2 (still phaseOrder 2, unlike the normal
    // grouping where the semifinal moves to phaseOrder 3).
    match({
      id: '3',
      phaseOrder: 2,
      round: 2,
      homeTeamTpId: '5',
      awayTeamTpId: '3',
      winner: 'home', // 5 beats 3
    }),
    match({
      id: '4',
      phaseOrder: 2,
      round: 2,
      homeTeamTpId: '1',
      awayTeamTpId: '7',
      winner: 'away', // 7 beats 1
    }),
    // Terminal: order 3, round 1 -- final (5 v 7) and bronze (3 v 1).
    match({
      id: '5',
      phaseOrder: 3,
      round: 1,
      homeTeamTpId: '5',
      awayTeamTpId: '7',
      winner: 'home', // final: 5 beats 7
    }),
    match({
      id: '6',
      phaseOrder: 3,
      round: 1,
      homeTeamTpId: '3',
      awayTeamTpId: '1',
      winner: 'away', // bronze: 1 beats 3
    }),
  ];
}

/**
 * Classifies in a season with 6 playoff places, unless told otherwise. A case
 * passes `undefined` to replace a default with no value.
 */
function classify(
  service: TpMatchCategoryService,
  options: Omit<ClassifyTpMatchOptions, 'playoffPlaces' | 'stagesUncertain'> & {
    playoffPlaces?: number | undefined;
    stagesUncertain?: boolean | undefined;
  },
) {
  return service.classify({
    playoffPlaces: 6,
    stagesUncertain: undefined,
    ...options,
  });
}

describe('TpMatchCategoryService', () => {
  let service: TpMatchCategoryService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [TpMatchCategoryService, TpPlayoffShapeService],
    }).compile();
    service = moduleRef.get(TpMatchCategoryService);
  });

  it('classifies a main-phase (phaseOrder 1) match as normal for a season competition', () => {
    const m = match({ id: '1', phaseOrder: 1 });
    expect(
      classify(service, {
        match: m,
        competitionType: 'season',
        competitionMatches: [m],
      }),
    ).toBe('normal');
  });

  it('classifies a main-phase (phaseOrder 1) match as normal for a cup competition', () => {
    const m = match({ id: '1', phaseOrder: 1 });
    expect(
      classify(service, {
        match: m,
        competitionType: 'cup',
        competitionMatches: [m],
      }),
    ).toBe('normal');
  });

  describe('6 playoff places (qualifier -> semifinal -> final+bronze)', () => {
    const matches = sixMatchSeason();

    it.each([
      [1, 'season_qualifier'],
      [2, 'season_qualifier'],
      [3, 'season_semi_final'],
      [4, 'season_semi_final'],
      [5, 'season_final'],
      [6, 'season_bronze'],
    ] as const)('classifies match %i as %s', (id, expected) => {
      const m = defined(
        matches.find((candidate) => candidate.id === String(id)),
      );
      expect(
        classify(service, {
          match: m,
          competitionType: 'season',
          competitionMatches: matches,
        }),
      ).toBe(expected);
    });
  });

  describe('6 playoff places with the tloegbbl-sasong-28 inverted grouping (qualifier+semifinal share phaseOrder 2, terminal alone at phaseOrder 3)', () => {
    const matches = sixMatchSeasonInvertedGrouping();

    it.each([
      [1, 'season_qualifier'],
      [2, 'season_qualifier'],
      [3, 'season_semi_final'],
      [4, 'season_semi_final'],
      [5, 'season_final'],
      [6, 'season_bronze'],
    ] as const)(
      'classifies match %i as %s (the sasong-28 inversion)',
      (id, expected) => {
        const m = defined(
          matches.find((candidate) => candidate.id === String(id)),
        );
        expect(
          classify(service, {
            match: m,
            competitionType: 'season',
            competitionMatches: matches,
          }),
        ).toBe(expected);
      },
    );
  });

  describe('4 playoff places (semifinal -> final+bronze, no qualifier; no local fixture example)', () => {
    const matches = fourMatchSeason();

    it.each([
      [1, 'season_semi_final'],
      [2, 'season_semi_final'],
      [3, 'season_final'],
      [4, 'season_bronze'],
    ] as const)('classifies match %i as %s', (id, expected) => {
      const m = defined(
        matches.find((candidate) => candidate.id === String(id)),
      );
      expect(
        classify(service, {
          match: m,
          competitionType: 'season',
          competitionMatches: matches,
          playoffPlaces: 4,
        }),
      ).toBe(expected);
    });
  });

  it('resolves the final/bronze split by transitive inference when one semifinal is a drawn tie (the sasong-29 case)', () => {
    // Semifinal A is a genuine draw (winner undetermined by score alone).
    // Semifinal B has a clear winner (team 5). Team 1 (from the drawn
    // semifinal) faces confirmed-winner team 5 in the terminal round --
    // since only one terminal match can contain a confirmed winner, that
    // match must be the final, and by transitivity team 1 must have won its
    // drawn semifinal on some tiebreak the score doesn't expose. The other
    // terminal match (3 v 7) is therefore bronze.
    const matches: TpBracketMatch[] = [
      match({
        id: '1',
        phaseOrder: 2,
        round: 1,
        homeTeamTpId: '1',
        awayTeamTpId: '3',
        winner: 'draw',
      }),
      match({
        id: '2',
        phaseOrder: 2,
        round: 1,
        homeTeamTpId: '5',
        awayTeamTpId: '7',
        winner: 'home', // 5 beats 7
      }),
      match({
        id: '3',
        phaseOrder: 3,
        round: 1,
        homeTeamTpId: '1',
        awayTeamTpId: '5',
        winner: 'away', // final: 5 beats 1
      }),
      match({
        id: '4',
        phaseOrder: 3,
        round: 1,
        homeTeamTpId: '3',
        awayTeamTpId: '7',
        winner: 'home', // bronze: 3 beats 7
      }),
    ];

    const finalMatch = defined(matches.find((m) => m.id === '3'));
    const bronzeMatch = defined(matches.find((m) => m.id === '4'));

    expect(
      classify(service, {
        match: finalMatch,
        competitionType: 'season',
        competitionMatches: matches,
        playoffPlaces: 4,
      }),
    ).toBe('season_final');
    expect(
      classify(service, {
        match: bronzeMatch,
        competitionType: 'season',
        competitionMatches: matches,
        playoffPlaces: 4,
      }),
    ).toBe('season_bronze');
  });

  it('throws when both semifinal-stage matches are drawn (unresolvable)', () => {
    const matches: TpBracketMatch[] = [
      match({
        id: '1',
        phaseOrder: 2,
        round: 1,
        homeTeamTpId: '1',
        awayTeamTpId: '3',
        winner: 'draw',
      }),
      match({
        id: '2',
        phaseOrder: 2,
        round: 1,
        homeTeamTpId: '5',
        awayTeamTpId: '7',
        winner: 'draw',
      }),
      match({
        id: '3',
        phaseOrder: 3,
        round: 1,
        homeTeamTpId: '1',
        awayTeamTpId: '5',
        winner: 'home',
      }),
      match({
        id: '4',
        phaseOrder: 3,
        round: 1,
        homeTeamTpId: '3',
        awayTeamTpId: '7',
        winner: 'home',
      }),
    ];
    const terminalMatch = defined(matches.find((m) => m.id === '3'));

    expect(() =>
      classify(service, {
        match: terminalMatch,
        competitionType: 'season',
        competitionMatches: matches,
        playoffPlaces: 4,
      }),
    ).toThrow(
      /its playoff stage could not be told: neither semifinal has a winner/v,
    );
  });

  it('throws when the terminal stage cannot be split into exactly one final and one bronze candidate', () => {
    // A synthetic, structurally-invalid bracket: both semifinal matches have
    // confirmed winners (5 and 7), but BOTH terminal matches happen to
    // contain one of those winners -- a real bracket can never produce this
    // (a team can only play in one terminal match), but the guard must
    // still catch it and throw rather than pick one arbitrarily.
    const matches: TpBracketMatch[] = [
      match({
        id: '1',
        phaseOrder: 2,
        round: 1,
        homeTeamTpId: '5',
        awayTeamTpId: '6',
        winner: 'home', // 5 beats 6
      }),
      match({
        id: '2',
        phaseOrder: 2,
        round: 1,
        homeTeamTpId: '7',
        awayTeamTpId: '8',
        winner: 'home', // 7 beats 8
      }),
      match({
        id: '3',
        phaseOrder: 3,
        round: 1,
        homeTeamTpId: '5',
        awayTeamTpId: '3',
        winner: 'home',
      }),
      match({
        id: '4',
        phaseOrder: 3,
        round: 1,
        homeTeamTpId: '7',
        awayTeamTpId: '1',
        winner: 'home',
      }),
    ];
    const terminalMatch = defined(matches.find((m) => m.id === '3'));

    expect(() =>
      classify(service, {
        match: terminalMatch,
        competitionType: 'season',
        competitionMatches: matches,
        playoffPlaces: 4,
      }),
    ).toThrow(
      /exactly one of the two matches of its last stage should have a semifinal winner, but 2 do/v,
    );
  });

  describe('a partly drawn playoff', () => {
    /** The matches drawn so far, those of the last stage not played yet. */
    function drawnSoFar(
      season: TpBracketMatch[],
      ids: string[],
    ): TpBracketMatch[] {
      const drawn = season.filter(({ id }) => ids.includes(id));
      const last = defined(drawn[drawn.length - 1]);
      return drawn.map((m) =>
        m.phaseOrder === last.phaseOrder && m.round === last.round
          ? { ...m, winner: undefined }
          : m,
      );
    }
    const Q = 'season_qualifier';
    const S = 'season_semi_final';
    const F = 'season_final';
    const B = 'season_bronze';

    it.each([
      ['one qualifier', ['1'], [Q]],
      ['both qualifiers', ['1', '2'], [Q, Q]],
      ['one semifinal', ['1', '2', '3'], [Q, Q, S]],
      ['both semifinals', ['1', '2', '3', '4'], [Q, Q, S, S]],
      ['only the final', ['1', '2', '3', '4', '5'], [Q, Q, S, S, F]],
      ['only the bronze match', ['1', '2', '3', '4', '6'], [Q, Q, S, S, B]],
      ['every match', ['1', '2', '3', '4', '5', '6'], [Q, Q, S, S, F, B]],
    ])(
      'with 6 places is classified when drawn up to %s',
      (_drawn, ids, expected) => {
        const matches = drawnSoFar(sixMatchSeason(), ids);
        expect(
          matches.map((m) =>
            classify(service, {
              match: m,
              competitionType: 'season',
              competitionMatches: matches,
            }),
          ),
        ).toEqual(expected);
      },
    );

    it.each([
      ['one semifinal', ['1'], [S]],
      ['both semifinals', ['1', '2'], [S, S]],
      ['only the final', ['1', '2', '3'], [S, S, F]],
      ['only the bronze match', ['1', '2', '4'], [S, S, B]],
      ['every match', ['1', '2', '3', '4'], [S, S, F, B]],
    ])(
      'with 4 places is classified when drawn up to %s',
      (_drawn, ids, expected) => {
        const matches = drawnSoFar(fourMatchSeason(), ids);
        expect(
          matches.map((m) =>
            classify(service, {
              match: m,
              competitionType: 'season',
              competitionMatches: matches,
              playoffPlaces: 4,
            }),
          ),
        ).toEqual(expected);
      },
    );

    it.each([
      { which: 'has the winner of the other', home: '1', away: '5', stage: F },
      {
        which: 'lacks the winner of the other',
        home: '3',
        away: '7',
        stage: B,
      },
    ])(
      'with a drawn semifinal, the only last-stage match drawn, which $which, is told',
      ({ home, away, stage }) => {
        const last = match({
          id: '3',
          phaseOrder: 3,
          homeTeamTpId: home,
          awayTeamTpId: away,
          winner: undefined,
        });
        const matches = [
          match({
            id: '1',
            phaseOrder: 2,
            homeTeamTpId: '1',
            awayTeamTpId: '3',
            winner: 'draw',
          }),
          match({
            id: '2',
            phaseOrder: 2,
            homeTeamTpId: '5',
            awayTeamTpId: '7',
            winner: 'home', // 5 beats 7
          }),
          last,
        ];
        expect(
          classify(service, {
            match: last,
            competitionType: 'season',
            competitionMatches: matches,
            playoffPlaces: 4,
          }),
        ).toBe(stage);
      },
    );
  });

  it.each([
    { home: '5', away: '3' },
    { home: '1', away: '7' },
  ])(
    'throws when both semifinals have a winner and the only last-stage match drawn up, $home v $away, has one of them',
    ({ home, away }) => {
      const last = match({
        id: '5',
        phaseOrder: 3,
        homeTeamTpId: home,
        awayTeamTpId: away,
        winner: undefined,
      });
      const semifinals = fourMatchSeason().slice(0, 2); // 5 and 7 win
      expect(() =>
        classify(service, {
          match: last,
          competitionType: 'season',
          competitionMatches: [...semifinals, last],
          playoffPlaces: 4,
        }),
      ).toThrow(
        /its playoff stage could not be told: the only match of its last stage should have both semifinal winners or neither, but has one/v,
      );
    },
  );

  describe('the only last-stage match drawn up has a team of neither semifinal', () => {
    // 5 beats 3, then 7 beats 1.
    const first = defined(fourMatchSeason()[0]);
    const second = defined(fourMatchSeason()[1]);
    const bothWon = [first, second];
    const oneTied: TpBracketMatch[] = [first, { ...second, winner: 'draw' }];

    it.each([
      {
        state: 'both semifinals won',
        semifinals: bothWon,
        home: '9',
        away: '8',
      },
      {
        state: 'both semifinals won',
        semifinals: bothWon,
        home: '5',
        away: '9',
      },
      {
        state: 'both semifinals won',
        semifinals: bothWon,
        home: '9',
        away: '3',
      },
      {
        state: 'one semifinal tied',
        semifinals: oneTied,
        home: '5',
        away: '9',
      },
      {
        state: 'one semifinal tied',
        semifinals: oneTied,
        home: '9',
        away: '3',
      },
    ])('throws with $state and $home v $away', ({ semifinals, home, away }) => {
      const last = match({
        id: '5',
        phaseOrder: 3,
        homeTeamTpId: home,
        awayTeamTpId: away,
        winner: undefined,
      });
      expect(() =>
        classify(service, {
          match: last,
          competitionType: 'season',
          competitionMatches: [...semifinals, last],
          playoffPlaces: 4,
        }),
      ).toThrow(
        'its playoff stage could not be told: the only match of its last stage has a team that played in neither semifinal',
      );
    });
  });

  describe('the only last-stage match drawn up does not fit the semifinals', () => {
    // 5 beats 3, then 7 beats 1.
    const first = defined(fourMatchSeason()[0]);
    const second = defined(fourMatchSeason()[1]);
    const oneTied: TpBracketMatch[] = [first, { ...second, winner: 'draw' }];
    const classifyLast = (
      semifinals: TpBracketMatch[],
      home: string,
      away: string,
    ) => {
      const last = match({
        id: '5',
        phaseOrder: 3,
        homeTeamTpId: home,
        awayTeamTpId: away,
        winner: undefined,
      });
      return () =>
        classify(service, {
          match: last,
          competitionType: 'season',
          competitionMatches: [...semifinals, last],
          playoffPlaces: 4,
        });
    };

    it.each([
      {
        state: 'the tied semifinal',
        semifinals: oneTied,
        home: '7',
        away: '1',
      },
      {
        state: 'the one semifinal drawn up',
        semifinals: [first],
        home: '5',
        away: '3',
      },
    ])(
      'throws when it pairs the two teams of $state, $home v $away',
      ({ semifinals, home, away }) => {
        expect(classifyLast(semifinals, home, away)).toThrow(
          'its playoff stage could not be told: the only match of its last stage pairs the two teams of one semifinal',
        );
      },
    );

    it.each([
      { home: '5', away: '7' },
      { home: '9', away: '3' },
    ])(
      'blames the missing semifinal when only one is drawn up and the match is $home v $away',
      ({ home, away }) => {
        expect(classifyLast([first], home, away)).toThrow(
          'its playoff stage could not be told: the only match of its last stage has a team that did not play in the only semifinal in the bracket, so the other semifinal is missing',
        );
      },
    );
  });

  describe('2 playoff places', () => {
    const final = match({ id: '1', phaseOrder: 2, winner: undefined });

    it('classifies the one playoff match as the final', () => {
      expect(
        classify(service, {
          match: final,
          competitionType: 'season',
          competitionMatches: [match({ id: '9' }), final],
          playoffPlaces: 2,
        }),
      ).toBe('season_final');
    });

    it('throws when its one stage has two matches', () => {
      expect(() =>
        classify(service, {
          match: final,
          competitionType: 'season',
          competitionMatches: [final, match({ id: '2', phaseOrder: 2 })],
          playoffPlaces: 2,
        }),
      ).toThrow(
        /phase order 2 round 1 has 2 matches, but that stage has at most 1/v,
      );
    });
  });

  it('throws when a stage has more than two matches', () => {
    const matches = ['1', '2', '3'].map((id) => match({ id, phaseOrder: 2 }));
    expect(() =>
      classify(service, {
        match: defined(matches[0]),
        competitionType: 'season',
        competitionMatches: matches,
      }),
    ).toThrow(
      /phase order 2 round 1 has 3 matches, but that stage has at most 2/v,
    );
  });

  it.each([
    [6, 4],
    [4, 3],
    [2, 2],
  ])(
    'throws when a playoff with %i places has %i stages',
    (playoffPlaces, stages) => {
      const matches = Array.from({ length: stages }, (_, index) =>
        match({ id: String(index + 1), phaseOrder: index + 2 }),
      );
      expect(() =>
        classify(service, {
          match: defined(matches[0]),
          competitionType: 'season',
          competitionMatches: matches,
          playoffPlaces,
        }),
      ).toThrow(
        `its competition has ${stages} playoff stages, but one with ${playoffPlaces} playoff places has at most ${stages - 1}`,
      );
    },
  );

  it.each([
    [undefined, /its tournament gives no single number of playoff places/v],
    [
      8,
      /its tournament gives 8 playoff places, and only 2, 4 and 6 are known/v,
    ],
  ])(
    'throws for a playoff match when the playoff places are %s, whatever the match count',
    (playoffPlaces, message) => {
      const matches = sixMatchSeason();
      expect(() =>
        classify(service, {
          match: defined(matches[0]),
          competitionType: 'season',
          competitionMatches: matches,
          playoffPlaces,
        }),
      ).toThrow(message);
    },
  );

  it('throws for every playoff match when an earlier part of the bracket may be missing', () => {
    const matches = sixMatchSeason();
    for (const m of matches) {
      expect(() =>
        classify(service, {
          match: m,
          competitionType: 'season',
          competitionMatches: matches,
          stagesUncertain: true,
        }),
      ).toThrow(
        "its playoff stage could not be told: part of its competition's bracket is missing or could not be read, so an earlier playoff stage may be missing",
      );
    }
  });

  it.each(['season', 'cup'] as const)(
    'classifies a main-phase match of a %s as normal when part of the bracket may be missing',
    (competitionType) => {
      const m = match({ id: '1' });
      expect(
        classify(service, {
          match: m,
          competitionType,
          competitionMatches: [m, ...sixMatchSeason()],
          stagesUncertain: true,
        }),
      ).toBe('normal');
    },
  );

  it('needs no playoff places for a main-phase match', () => {
    const m = match({ id: '1' });
    expect(
      classify(service, {
        match: m,
        competitionType: 'season',
        competitionMatches: [m],
        playoffPlaces: undefined,
      }),
    ).toBe('normal');
  });

  it('throws for a cup competition match with a non-main phase (no confirmed cup playoff mapping)', () => {
    const m = match({ id: '9', phaseOrder: 2, round: 1 });
    expect(() =>
      classify(service, {
        match: m,
        competitionType: 'cup',
        competitionMatches: [m],
      }),
    ).toThrow(/phase order 2 is not the main phase \(order 1\)/v);
  });

  it('throws for a cup match in a non-main phase even when the competition has a valid season-shaped bracket', () => {
    const matches = fourMatchSeason();

    expect(() =>
      classify(service, {
        match: defined(matches[2]),
        competitionType: 'cup',
        competitionMatches: matches,
      }),
    ).toThrow(/no cup is known to have a later phase/v);
  });

  it('ignores main-phase matches when classifying the bracket stages', () => {
    const matches = [
      match({ id: '11', phaseOrder: 1, round: 1 }),
      match({ id: '12', phaseOrder: 1, round: 2 }),
      ...sixMatchSeason(),
    ];

    const categories = matches.map((m) =>
      classify(service, {
        match: m,
        competitionType: 'season',
        competitionMatches: matches,
      }),
    );

    expect(categories).toEqual([
      'normal',
      'normal',
      'season_qualifier',
      'season_qualifier',
      'season_semi_final',
      'season_semi_final',
      'season_final',
      'season_bronze',
    ]);
  });

  it('finds the stages by sorted position when the matches are listed out of order', () => {
    const matches = [...sixMatchSeason()].reverse();
    const invertedGrouping = [...sixMatchSeasonInvertedGrouping()].reverse();

    const categoryOf = (list: TpBracketMatch[], id: string) =>
      classify(service, {
        match: defined(list.find((m) => m.id === id)),
        competitionType: 'season',
        competitionMatches: list,
      });

    expect(
      [1, 2, 3, 4, 5, 6].map((id) => categoryOf(matches, String(id))),
    ).toEqual([
      'season_qualifier',
      'season_qualifier',
      'season_semi_final',
      'season_semi_final',
      'season_final',
      'season_bronze',
    ]);
    expect(
      [1, 2, 3, 4, 5, 6].map((id) => categoryOf(invertedGrouping, String(id))),
    ).toEqual([
      'season_qualifier',
      'season_qualifier',
      'season_semi_final',
      'season_semi_final',
      'season_final',
      'season_bronze',
    ]);
  });

  it('traces a confirmed away-side semifinal winner when the other semifinal is drawn', () => {
    const matches: TpBracketMatch[] = [
      match({
        id: '1',
        phaseOrder: 2,
        round: 1,
        homeTeamTpId: '1',
        awayTeamTpId: '3',
        winner: 'draw',
      }),
      match({
        id: '2',
        phaseOrder: 2,
        round: 1,
        homeTeamTpId: '5',
        awayTeamTpId: '7',
        winner: 'away', // 7 beats 5
      }),
      match({
        id: '3',
        phaseOrder: 3,
        round: 1,
        homeTeamTpId: '3',
        awayTeamTpId: '7',
        winner: 'home',
      }),
      match({
        id: '4',
        phaseOrder: 3,
        round: 1,
        homeTeamTpId: '1',
        awayTeamTpId: '5',
        winner: 'home',
      }),
    ];

    expect(
      classify(service, {
        match: defined(matches[2]),
        competitionType: 'season',
        competitionMatches: matches,
        playoffPlaces: 4,
      }),
    ).toBe('season_final');
    expect(
      classify(service, {
        match: defined(matches[3]),
        competitionType: 'season',
        competitionMatches: matches,
        playoffPlaces: 4,
      }),
    ).toBe('season_bronze');
  });

  it('throws when the match is not among its own competition matches', () => {
    const matches = fourMatchSeason();
    const stranger = match({ id: '99', phaseOrder: 2, round: 2 });

    expect(() =>
      classify(service, {
        match: stranger,
        competitionType: 'season',
        competitionMatches: matches,
        playoffPlaces: 4,
      }),
    ).toThrow(/it is not in its competition's bracket/v);
  });

  it('never returns a season_* category for a cup competition', () => {
    const m = match({ id: '1', phaseOrder: 1 });
    const result = classify(service, {
      match: m,
      competitionType: 'cup',
      competitionMatches: [m],
    });
    expect(result).toBe('normal');
    expect(result).not.toMatch(/^season_/v);
  });

  it('never returns cup_final for a season competition', () => {
    const m = match({ id: '1', phaseOrder: 1 });
    const result = classify(service, {
      match: m,
      competitionType: 'season',
      competitionMatches: [m],
    });
    expect(result).not.toBe('cup_final');
  });
});

import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import type {
  StatReductionEventRow,
  TeamCompetitionRow,
} from './fill-plan.types';
import {
  type LastingInjuryInput,
  LastingInjuryProofService,
} from './lasting-injury-proof.service';

const at = (day: string): Date => new Date(`${day}T19:00:00+00:00`);
const UNREADABLE = new Date('not a date');

/** One MA reduction on 1 March 2024, in competition 50. */
function reduction(
  overrides: Partial<StatReductionEventRow> = {},
): StatReductionEventRow {
  return {
    playerId: 1,
    characteristic: 'ma',
    competitionId: 50,
    playedAt: at('2024-03-01'),
    ...overrides,
  };
}

/** A season, competition 50, played from February to 1 April 2024. */
function season(
  overrides: Partial<TeamCompetitionRow> = {},
): TeamCompetitionRow {
  return {
    playerId: 1,
    competitionId: 50,
    competitionType: 'season',
    firstPlayedAt: at('2024-02-01'),
    lastPlayedAt: at('2024-04-01'),
    // Unless a case says otherwise, the team played to the competition's end.
    competitionEndedAt: overrides.lastPlayedAt ?? at('2024-04-01'),
    ...overrides,
  };
}

/** `season()` as a cup. */
function cup(overrides: Partial<TeamCompetitionRow> = {}): TeamCompetitionRow {
  return season({ competitionType: 'cup', ...overrides });
}

/** Dates of a competition played from May to September 2024. */
const AFTERWARDS = {
  firstPlayedAt: at('2024-05-01'),
  lastPlayedAt: at('2024-09-01'),
  competitionEndedAt: at('2024-09-01'),
};

/** A player injured in his team's only competition, a season, who is not known to have left. */
function proofInput(
  overrides: Partial<LastingInjuryInput> = {},
): LastingInjuryInput {
  return {
    reductions: [reduction()],
    competitions: [season()],
    rulesSetsNeverHeal: [false],
    leftAt: undefined,
    ...overrides,
  };
}

const ONE_MA = { ma: 1, st: 0, ag: 0, pa: 0, av: 0 };

describe('LastingInjuryProofService', () => {
  let service: LastingInjuryProofService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [LastingInjuryProofService],
    }).compile();
    service = moduleRef.get(LastingInjuryProofService);
  });

  it('counts the reductions per characteristic', () => {
    expect(
      service.prove(
        proofInput({
          reductions: [
            reduction(),
            reduction({ characteristic: 'av' }),
            reduction(),
          ],
        }),
      ),
    ).toEqual({ ma: 2, st: 0, ag: 0, pa: 0, av: 1 });
  });

  it.each([[[false]], [[true]]])(
    'is uncertain without any reduction when the flags are %j',
    (rulesSetsNeverHeal) => {
      expect(
        service.prove(proofInput({ rulesSetsNeverHeal, reductions: [] })),
      ).toBeUndefined();
    },
  );

  it.each([
    ['there are no competition rows', []],
    ["they omit the reduction's own competition", [cup({ competitionId: 49 })]],
  ])('is uncertain when %s', (_name, competitions) => {
    expect(service.prove(proofInput({ competitions }))).toBeUndefined();
  });

  it('is uncertain when only some reductions are in a competition with a row', () => {
    expect(
      service.prove(
        proofInput({
          reductions: [reduction(), reduction({ competitionId: 51 })],
        }),
      ),
    ).toBeUndefined();
  });

  describe('by the rules sets of his era', () => {
    const playedOn = [season(), season({ competitionId: 51, ...AFTERWARDS })];

    it.each([[[true]], [[true, true, true]]])(
      'is certain whatever was played when the flags are %j',
      (rulesSetsNeverHeal) => {
        expect(
          service.prove(
            proofInput({ rulesSetsNeverHeal, competitions: playedOn }),
          ),
        ).toEqual(ONE_MA);
      },
    );

    it('reads no competition or time when they never heal', () => {
      expect(
        service.prove(
          proofInput({
            rulesSetsNeverHeal: [true],
            reductions: [reduction({ playedAt: UNREADABLE })],
            competitions: [],
          }),
        ),
      ).toEqual(ONE_MA);
    });

    it.each([
      ['a mixed era', [true, false]],
      ['an era with no rules set', []],
      ['a rules set that may heal', [false]],
    ])('can heal in %s', (_name, rulesSetsNeverHeal) => {
      expect(
        service.prove(
          proofInput({ rulesSetsNeverHeal, competitions: playedOn }),
        ),
      ).toBeUndefined();
    });
  });

  describe('when no season ended after the injury', () => {
    it('is certain however many cups followed', () => {
      expect(
        service.prove(
          proofInput({
            competitions: [
              cup(),
              cup({ competitionId: 51, ...AFTERWARDS }),
              cup({
                competitionId: 52,
                firstPlayedAt: at('2024-10-01'),
                lastPlayedAt: at('2024-11-01'),
              }),
            ],
          }),
        ),
      ).toEqual(ONE_MA);
    });

    it('ignores a season that ended before it', () => {
      expect(
        service.prove(
          proofInput({
            competitions: [
              season({
                competitionId: 49,
                firstPlayedAt: at('2023-10-01'),
                lastPlayedAt: at('2023-12-01'),
              }),
              cup(),
              cup({ competitionId: 51, ...AFTERWARDS }),
            ],
          }),
        ),
      ).toEqual(ONE_MA);
    });

    it('counts a season whose last match was played at that very time', () => {
      expect(
        service.prove(
          proofInput({
            competitions: [
              season({ competitionId: 49, lastPlayedAt: at('2024-03-01') }),
              cup(),
            ],
          }),
        ),
      ).toBeUndefined();
    });
  });

  describe('when a season ended after the injury', () => {
    it('is certain when the team played nothing since', () => {
      expect(service.prove(proofInput())).toEqual(ONE_MA);
    });

    it('is certain when the injury was in a cup before the season', () => {
      expect(
        service.prove(
          proofInput({
            competitions: [cup(), season({ competitionId: 51, ...AFTERWARDS })],
          }),
        ),
      ).toEqual(ONE_MA);
    });

    it('counts reductions from both a cup and the season after it', () => {
      expect(
        service.prove(
          proofInput({
            reductions: [
              reduction(),
              reduction({
                characteristic: 'av',
                competitionId: 51,
                playedAt: at('2024-06-01'),
              }),
            ],
            competitions: [cup(), season({ competitionId: 51, ...AFTERWARDS })],
          }),
        ),
      ).toEqual({ ma: 1, st: 0, ag: 0, pa: 0, av: 1 });
    });

    it.each([
      ['another season', season({ competitionId: 51, ...AFTERWARDS })],
      ['a cup', cup({ competitionId: 51, ...AFTERWARDS })],
      [
        'a cup that overlapped the season and ran past it',
        cup({
          competitionId: 51,
          firstPlayedAt: at('2024-03-10'),
          lastPlayedAt: at('2024-04-20'),
        }),
      ],
    ])('is uncertain when the team played on in %s', (_name, played) => {
      expect(
        service.prove(proofInput({ competitions: [season(), played] })),
      ).toBeUndefined();
    });

    it('is certain when an overlapping cup ended together with the season', () => {
      expect(
        service.prove(
          proofInput({
            competitions: [season(), cup({ competitionId: 51 })],
          }),
        ),
      ).toEqual(ONE_MA);
    });

    it('takes the season that ended first', () => {
      expect(
        service.prove(
          proofInput({
            competitions: [
              season({
                competitionId: 52,
                firstPlayedAt: at('2024-10-01'),
                lastPlayedAt: at('2024-12-01'),
              }),
              season({ competitionId: 51, ...AFTERWARDS }),
              cup(),
            ],
          }),
        ),
      ).toBeUndefined();
    });

    it('measures from the earliest reduction, whatever their order', () => {
      expect(
        service.prove(
          proofInput({
            reductions: [
              reduction({ competitionId: 51, playedAt: at('2024-06-01') }),
              reduction(),
            ],
            competitions: [
              season(),
              season({ competitionId: 51, ...AFTERWARDS }),
            ],
          }),
        ),
      ).toBeUndefined();
    });
  });

  describe('when he left and the team played on', () => {
    const NEXT = season({ competitionId: 51, ...AFTERWARDS });
    /** Started during the season of his injury and ended after it. */
    const OVERLAPPING = cup({
      competitionId: 51,
      firstPlayedAt: at('2024-03-10'),
      lastPlayedAt: at('2024-04-20'),
    });

    it.each([
      ['during the season', at('2024-03-15'), NEXT],
      ["at the season's last match", at('2024-04-01'), NEXT],
      ['between the two', at('2024-04-15'), NEXT],
      [
        'before the season ended, during an overlapping cup',
        at('2024-03-15'),
        OVERLAPPING,
      ],
      [
        "at the season's last match, during an overlapping cup",
        at('2024-04-01'),
        OVERLAPPING,
      ],
    ])('is certain when he left %s', (_name, leftAt, played) => {
      expect(
        service.prove(proofInput({ leftAt, competitions: [season(), played] })),
      ).toEqual(ONE_MA);
    });

    it.each([
      ["at the next competition's first match", at('2024-05-01'), NEXT],
      ['during the next competition', at('2024-06-01'), NEXT],
      [
        'after the season ended, during an overlapping cup',
        at('2024-04-10'),
        OVERLAPPING,
      ],
    ])('is uncertain when he left %s', (_name, leftAt, played) => {
      expect(
        service.prove(proofInput({ leftAt, competitions: [season(), played] })),
      ).toBeUndefined();
    });

    it('is uncertain when only some later competitions started after he left', () => {
      expect(
        service.prove(
          proofInput({
            leftAt: at('2024-04-20'),
            competitions: [
              season(),
              NEXT,
              cup({
                competitionId: 52,
                firstPlayedAt: at('2024-04-10'),
                lastPlayedAt: at('2024-04-25'),
              }),
            ],
          }),
        ),
      ).toBeUndefined();
    });

    it('is uncertain when a reduction is recorded after he left', () => {
      expect(
        service.prove(
          proofInput({
            leftAt: at('2024-03-15'),
            reductions: [
              reduction(),
              reduction({ playedAt: at('2024-03-20') }),
            ],
            competitions: [season(), NEXT],
          }),
        ),
      ).toBeUndefined();
    });
  });

  describe('when his team was knocked out before the season ended', () => {
    /** His team's last season match came before the injury. */
    const KNOCKED_OUT = season({
      lastPlayedAt: at('2024-02-15'),
      competitionEndedAt: at('2024-04-01'),
    });
    /** A cup running alongside the season, where he was injured. */
    const ALONGSIDE = cup({
      competitionId: 51,
      firstPlayedAt: at('2024-02-20'),
      lastPlayedAt: at('2024-03-01'),
      competitionEndedAt: at('2024-03-01'),
    });
    const LATER = cup({ competitionId: 52, ...AFTERWARDS });
    const injuredInCup = [reduction({ competitionId: 51 })];

    it('is uncertain when the team played on after the season ended', () => {
      expect(
        service.prove(
          proofInput({
            reductions: injuredInCup,
            competitions: [KNOCKED_OUT, ALONGSIDE, LATER],
          }),
        ),
      ).toBeUndefined();
    });

    it('is certain when the team played nothing after the season ended', () => {
      expect(
        service.prove(
          proofInput({
            reductions: injuredInCup,
            competitions: [KNOCKED_OUT, ALONGSIDE],
          }),
        ),
      ).toEqual(ONE_MA);
    });

    it('is certain when he left before the season ended', () => {
      expect(
        service.prove(
          proofInput({
            leftAt: at('2024-03-20'),
            reductions: injuredInCup,
            competitions: [
              KNOCKED_OUT,
              cup({
                competitionId: 51,
                firstPlayedAt: at('2024-02-20'),
                lastPlayedAt: at('2024-04-20'),
              }),
            ],
          }),
        ),
      ).toEqual(ONE_MA);
    });
  });

  describe('with a time that cannot be read', () => {
    it.each<[string, Partial<LastingInjuryInput>]>([
      [
        'one of the reductions',
        {
          reductions: [reduction(), reduction({ playedAt: UNREADABLE })],
        },
      ],
      [
        "the season's end",
        { competitions: [season({ lastPlayedAt: UNREADABLE })] },
      ],
      [
        'the end of the season as a whole',
        { competitions: [season({ competitionEndedAt: UNREADABLE })] },
      ],
      [
        "a cup's end after a season",
        {
          competitions: [
            season(),
            cup({ competitionId: 51, lastPlayedAt: UNREADABLE }),
          ],
        },
      ],
      [
        'when he left',
        {
          leftAt: UNREADABLE,
          competitions: [
            season(),
            season({ competitionId: 51, ...AFTERWARDS }),
          ],
        },
      ],
      [
        "the next competition's start",
        {
          leftAt: at('2024-04-15'),
          competitions: [
            season(),
            season({
              competitionId: 51,
              ...AFTERWARDS,
              firstPlayedAt: UNREADABLE,
            }),
          ],
        },
      ],
    ])('is uncertain for %s', (_name, overrides) => {
      expect(service.prove(proofInput(overrides))).toBeUndefined();
    });

    it("does not read a cup's end when no season ended after the injury", () => {
      expect(
        service.prove(
          proofInput({
            competitions: [
              cup(),
              cup({ competitionId: 51, lastPlayedAt: UNREADABLE }),
            ],
          }),
        ),
      ).toEqual(ONE_MA);
    });
  });
});

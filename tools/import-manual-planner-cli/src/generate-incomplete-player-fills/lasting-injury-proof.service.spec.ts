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

function reduction(
  overrides: Partial<StatReductionEventRow> = {},
): StatReductionEventRow {
  return {
    playerId: 1,
    characteristic: 'ma',
    competitionId: 50,
    playedAt: new Date('2024-03-01T19:00:00+00:00'),
    ...overrides,
  };
}

function competition(
  overrides: Partial<TeamCompetitionRow> = {},
): TeamCompetitionRow {
  return {
    playerId: 1,
    competitionId: 50,
    firstPlayedAt: new Date('2024-02-01T19:00:00+00:00'),
    lastPlayedAt: new Date('2024-04-01T19:00:00+00:00'),
    ...overrides,
  };
}

/** A player under one rules set that may heal, with no recorded death: only the one-competition proof applies. */
function proofInput(
  overrides: Partial<LastingInjuryInput> = {},
): LastingInjuryInput {
  return {
    reductions: [reduction()],
    competitions: [competition()],
    rulesSetsNeverHeal: [false],
    diedAt: undefined,
    ...overrides,
  };
}

describe('LastingInjuryProofService', () => {
  let service: LastingInjuryProofService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [LastingInjuryProofService],
    }).compile();
    service = moduleRef.get(LastingInjuryProofService);
  });

  it('counts the reductions per characteristic when all fall in his last competition', () => {
    expect(
      service.prove(
        proofInput({
          reductions: [
            reduction(),
            reduction({ characteristic: 'av' }),
            reduction({ characteristic: 'ma' }),
          ],
          competitions: [competition()],
        }),
      ),
    ).toEqual({ ma: 2, st: 0, ag: 0, pa: 0, av: 1 });
  });

  it('is uncertain without any competition rows', () => {
    expect(
      service.prove(
        proofInput({ reductions: [reduction()], competitions: [] }),
      ),
    ).toBeUndefined();
  });

  it('is uncertain when the competition rows omit the reductions own competition', () => {
    expect(
      service.prove(
        proofInput({
          reductions: [reduction()],
          competitions: [
            competition({
              competitionId: 49,
              lastPlayedAt: new Date('2023-12-01T19:00:00+00:00'),
            }),
          ],
        }),
      ),
    ).toBeUndefined();
  });

  it('is uncertain without any reduction', () => {
    expect(
      service.prove(
        proofInput({ reductions: [], competitions: [competition()] }),
      ),
    ).toBeUndefined();
  });

  it('is uncertain when the reductions span two competitions', () => {
    expect(
      service.prove(
        proofInput({
          reductions: [reduction(), reduction({ competitionId: 51 })],
          competitions: [competition(), competition({ competitionId: 51 })],
        }),
      ),
    ).toBeUndefined();
  });

  it('is uncertain when his team era played another competition afterwards', () => {
    expect(
      service.prove(
        proofInput({
          reductions: [reduction()],
          competitions: [
            competition(),
            competition({
              competitionId: 51,
              lastPlayedAt: new Date('2024-09-01T19:00:00+00:00'),
            }),
          ],
        }),
      ),
    ).toBeUndefined();
  });

  it('ignores another competition that ended before the first reduction', () => {
    expect(
      service.prove(
        proofInput({
          reductions: [reduction()],
          competitions: [
            competition({
              competitionId: 49,
              lastPlayedAt: new Date('2023-12-01T19:00:00+00:00'),
            }),
            competition(),
          ],
        }),
      ),
    ).toEqual({ ma: 1, st: 0, ag: 0, pa: 0, av: 0 });
  });

  it('ignores another competition whose last match is the reduction match', () => {
    expect(
      service.prove(
        proofInput({
          reductions: [reduction()],
          competitions: [
            competition(),
            competition({
              competitionId: 51,
              lastPlayedAt: new Date('2024-03-01T19:00:00+00:00'),
            }),
          ],
        }),
      ),
    ).toEqual({ ma: 1, st: 0, ag: 0, pa: 0, av: 0 });
  });

  it('measures from the earliest reduction', () => {
    expect(
      service.prove(
        proofInput({
          reductions: [
            reduction({ playedAt: new Date('2024-05-01T19:00:00+00:00') }),
            reduction({ playedAt: new Date('2024-03-01T19:00:00+00:00') }),
          ],
          competitions: [
            competition(),
            competition({
              competitionId: 51,
              lastPlayedAt: new Date('2024-04-01T19:00:00+00:00'),
            }),
          ],
        }),
      ),
    ).toBeUndefined();
  });

  it('is uncertain when a date cannot be read', () => {
    expect(
      service.prove(
        proofInput({
          reductions: [reduction({ playedAt: new Date('not a date') })],
          competitions: [competition()],
        }),
      ),
    ).toBeUndefined();
    expect(
      service.prove(
        proofInput({
          reductions: [reduction()],
          competitions: [
            competition(),
            competition({
              competitionId: 51,
              lastPlayedAt: new Date('not a date'),
            }),
          ],
        }),
      ),
    ).toBeUndefined();
  });

  it('is uncertain when only some reductions are in a competition with no row', () => {
    expect(
      service.prove(
        proofInput({
          diedAt: new Date('2024-03-15T19:00:00+00:00'),
          reductions: [
            reduction(),
            reduction({
              competitionId: 51,
              playedAt: new Date('2024-03-05T19:00:00+00:00'),
            }),
          ],
          competitions: [competition()],
        }),
      ),
    ).toBeUndefined();
  });

  it('is uncertain when only one of two reductions has an unreadable date', () => {
    expect(
      service.prove(
        proofInput({
          reductions: [
            reduction(),
            reduction({ playedAt: new Date('not a date') }),
          ],
          competitions: [competition()],
        }),
      ),
    ).toBeUndefined();
  });

  describe('in an era whose rules sets never heal', () => {
    it.each([[[true]], [[true, true, true]]])(
      'counts reductions across competitions when the flags are %j',
      (rulesSetsNeverHeal) => {
        expect(
          service.prove(
            proofInput({
              rulesSetsNeverHeal,
              reductions: [
                reduction(),
                reduction({
                  characteristic: 'av',
                  competitionId: 51,
                  playedAt: new Date('2024-09-01T19:00:00+00:00'),
                }),
              ],
              competitions: [
                competition(),
                competition({
                  competitionId: 51,
                  firstPlayedAt: new Date('2024-08-01T19:00:00+00:00'),
                  lastPlayedAt: new Date('2024-10-01T19:00:00+00:00'),
                }),
              ],
            }),
          ),
        ).toEqual({ ma: 1, st: 0, ag: 0, pa: 0, av: 1 });
      },
    );

    it('counts reductions without competition rows or readable dates', () => {
      expect(
        service.prove(
          proofInput({
            rulesSetsNeverHeal: [true],
            reductions: [reduction({ playedAt: new Date('not a date') })],
            competitions: [],
          }),
        ),
      ).toEqual({ ma: 1, st: 0, ag: 0, pa: 0, av: 0 });
    });

    it('is still uncertain without any reduction', () => {
      expect(
        service.prove(
          proofInput({ rulesSetsNeverHeal: [true], reductions: [] }),
        ),
      ).toBeUndefined();
    });
  });

  describe('in an era that may heal', () => {
    const spanning = {
      reductions: [
        reduction(),
        reduction({
          competitionId: 51,
          playedAt: new Date('2024-09-01T19:00:00+00:00'),
        }),
      ],
      competitions: [
        competition(),
        competition({
          competitionId: 51,
          firstPlayedAt: new Date('2024-08-01T19:00:00+00:00'),
          lastPlayedAt: new Date('2024-10-01T19:00:00+00:00'),
        }),
      ],
    };

    it.each([
      ['a mixed era', [true, false]],
      ['an era with no rules set', []],
      ['a rules set that may heal', [false]],
      ['an era of rules sets that may heal', [false, false]],
    ])(
      'is uncertain across competitions in %s',
      (_name, rulesSetsNeverHeal) => {
        expect(
          service.prove(proofInput({ ...spanning, rulesSetsNeverHeal })),
        ).toBeUndefined();
      },
    );
  });

  describe('with a recorded death', () => {
    /** Reductions in competition 50 (Feb-Apr 2024); death on 15 March. */
    const DIED = new Date('2024-03-15T19:00:00+00:00');
    /**
     * A competition his team played after his death. It defeats the
     * one-competition proof, so a test using it reaches the death proof.
     */
    const PLAYED_ON = competition({
      competitionId: 51,
      firstPlayedAt: new Date('2024-05-01T19:00:00+00:00'),
      lastPlayedAt: new Date('2024-09-01T19:00:00+00:00'),
    });

    it("counts reductions when he died in the reductions' competition and the team played on", () => {
      expect(
        service.prove(
          proofInput({
            diedAt: DIED,
            reductions: [
              reduction(),
              reduction({
                characteristic: 'st',
                playedAt: new Date('2024-03-15T19:00:00+00:00'),
              }),
            ],
            competitions: [competition(), PLAYED_ON],
          }),
        ),
      ).toEqual({ ma: 1, st: 1, ag: 0, pa: 0, av: 0 });
    });

    it('is uncertain when he died in a later competition', () => {
      expect(
        service.prove(
          proofInput({
            diedAt: new Date('2024-06-01T19:00:00+00:00'),
            competitions: [
              competition(),
              competition({
                competitionId: 51,
                firstPlayedAt: new Date('2024-05-01T19:00:00+00:00'),
                lastPlayedAt: new Date('2024-06-01T19:00:00+00:00'),
              }),
            ],
          }),
        ),
      ).toBeUndefined();
    });

    it('is uncertain when his reductions span competitions before his death', () => {
      expect(
        service.prove(
          proofInput({
            diedAt: new Date('2024-06-01T19:00:00+00:00'),
            reductions: [
              reduction(),
              reduction({
                competitionId: 51,
                playedAt: new Date('2024-06-01T19:00:00+00:00'),
              }),
            ],
            competitions: [
              competition(),
              competition({
                competitionId: 51,
                firstPlayedAt: new Date('2024-05-01T19:00:00+00:00'),
                lastPlayedAt: new Date('2024-06-01T19:00:00+00:00'),
              }),
            ],
          }),
        ),
      ).toBeUndefined();
    });

    it('is uncertain when another competition overlaps the time between reduction and death', () => {
      expect(
        service.prove(
          proofInput({
            diedAt: DIED,
            competitions: [
              competition(),
              competition({
                competitionId: 51,
                firstPlayedAt: new Date('2024-03-10T19:00:00+00:00'),
                lastPlayedAt: new Date('2024-04-20T19:00:00+00:00'),
              }),
            ],
          }),
        ),
      ).toBeUndefined();
    });

    it('ignores another competition that ended before the first reduction', () => {
      expect(
        service.prove(
          proofInput({
            diedAt: DIED,
            competitions: [
              competition({
                competitionId: 49,
                firstPlayedAt: new Date('2023-10-01T19:00:00+00:00'),
                lastPlayedAt: new Date('2023-12-01T19:00:00+00:00'),
              }),
              competition(),
              PLAYED_ON,
            ],
          }),
        ),
      ).toEqual({ ma: 1, st: 0, ag: 0, pa: 0, av: 0 });
    });

    it('keeps the first of two reductions at the same time as the earliest', () => {
      expect(
        service.prove(
          proofInput({
            diedAt: DIED,
            reductions: [
              reduction(),
              reduction({ competitionId: 51, playedAt: reduction().playedAt }),
            ],
            competitions: [
              competition({
                firstPlayedAt: new Date('2024-01-01T19:00:00+00:00'),
                lastPlayedAt: new Date('2024-03-01T19:00:00+00:00'),
              }),
              competition({
                competitionId: 51,
                firstPlayedAt: new Date('2024-02-01T19:00:00+00:00'),
                lastPlayedAt: new Date('2024-04-01T19:00:00+00:00'),
              }),
            ],
          }),
        ),
      ).toBeUndefined();
    });

    it('ignores another competition whose last match is the earliest reduction', () => {
      expect(
        service.prove(
          proofInput({
            diedAt: DIED,
            competitions: [
              competition({
                competitionId: 49,
                firstPlayedAt: new Date('2024-01-01T19:00:00+00:00'),
                lastPlayedAt: new Date('2024-03-01T19:00:00+00:00'),
              }),
              competition(),
              PLAYED_ON,
            ],
          }),
        ),
      ).toEqual({ ma: 1, st: 0, ag: 0, pa: 0, av: 0 });
    });

    it('is uncertain when another competition starts on the day of his death match', () => {
      expect(
        service.prove(
          proofInput({
            diedAt: DIED,
            competitions: [
              competition(),
              competition({
                competitionId: 51,
                firstPlayedAt: DIED,
                lastPlayedAt: new Date('2024-09-01T19:00:00+00:00'),
              }),
            ],
          }),
        ),
      ).toBeUndefined();
    });

    it('is uncertain when a reduction is recorded after his death', () => {
      expect(
        service.prove(
          proofInput({
            diedAt: DIED,
            reductions: [
              reduction(),
              reduction({ playedAt: new Date('2024-03-20T19:00:00+00:00') }),
            ],
            competitions: [competition(), PLAYED_ON],
          }),
        ),
      ).toBeUndefined();
    });

    it('is uncertain when a reduction is in a competition with no row', () => {
      expect(
        service.prove(
          proofInput({
            diedAt: DIED,
            competitions: [competition({ competitionId: 49 })],
          }),
        ),
      ).toBeUndefined();
    });

    it.each([
      [
        'the death date',
        {
          diedAt: new Date('not a date'),
          competitions: [competition(), PLAYED_ON],
        },
      ],
      [
        "another competition's first match",
        {
          diedAt: DIED,
          competitions: [
            competition(),
            PLAYED_ON,
            competition({
              competitionId: 52,
              firstPlayedAt: new Date('not a date'),
              lastPlayedAt: new Date('2024-01-15T19:00:00+00:00'),
            }),
          ],
        },
      ],
      [
        "another competition's last match",
        {
          diedAt: DIED,
          competitions: [
            competition(),
            competition({
              competitionId: 51,
              firstPlayedAt: new Date('2024-05-01T19:00:00+00:00'),
              lastPlayedAt: new Date('not a date'),
            }),
          ],
        },
      ],
    ])('is uncertain when %s cannot be read', (_name, overrides) => {
      expect(service.prove(proofInput(overrides))).toBeUndefined();
    });
  });
});

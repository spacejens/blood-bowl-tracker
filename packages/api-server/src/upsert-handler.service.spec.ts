import {
  AdvancementCostValidationError,
  BountySettlementError,
  CharacteristicFormatMismatchError,
  CompetitionEnrollmentError,
  KeywordValidationError,
  ManualImportBatchContentMismatchError,
  MatchCategoryMismatchError,
  MatchEventValidationError,
  MatchScheduleConflictError,
  MissingRequiredFieldError,
  PositionSkillCategoryValidationError,
  PositionValidationError,
  SkillValidationError,
  SppAwardValueValidationError,
  SyncBatchValidationError,
  TrophyAwardCompetitionGroupMismatchError,
  TrophyAwardGrantedSkillError,
  TrophyAwardRecipientMismatchError,
} from '@blood-bowl-tracker/game-data';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ConflictErrors } from './upsert-handler.service';
import { UpsertHandlerService } from './upsert-handler.service';

class TestConflictError extends Error {}
class ConflictReply extends Error {}
class BadRequestReply extends Error {}

describe('UpsertHandlerService', () => {
  let handler: UpsertHandlerService;
  let errors: ConflictErrors;

  beforeEach(async () => {
    errors = {
      CONFLICT: vi.fn(
        ({ message }: { message: string }) => new ConflictReply(message),
      ),
      BAD_REQUEST: vi.fn(
        ({ message }: { message: string }) => new BadRequestReply(message),
      ),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [UpsertHandlerService],
    }).compile();
    handler = moduleRef.get(UpsertHandlerService);
  });

  it('flattens the entity and created flag on success', async () => {
    await expect(
      handler.run(errors, TestConflictError, () =>
        Promise.resolve({ entity: { id: 1, name: 'Griff' }, created: true }),
      ),
    ).resolves.toEqual({ id: 1, name: 'Griff', created: true });
  });

  it('translates the entity conflict error into a CONFLICT reply', async () => {
    await expect(
      handler.run(errors, TestConflictError, () => {
        throw new TestConflictError('two matches');
      }),
    ).rejects.toBeInstanceOf(ConflictReply);
    expect(errors.CONFLICT).toHaveBeenCalledWith({ message: 'two matches' });
  });

  it('translates a missing-required-field error into a BAD_REQUEST reply', async () => {
    await expect(
      handler.run(errors, TestConflictError, () => {
        throw new MissingRequiredFieldError(
          'Cannot create new eras: missing required field(s): leagueId',
        );
      }),
    ).rejects.toBeInstanceOf(BadRequestReply);
    expect(errors.BAD_REQUEST).toHaveBeenCalledWith({
      message: 'Cannot create new eras: missing required field(s): leagueId',
    });
  });

  it('translates a match category mismatch error into a BAD_REQUEST reply', async () => {
    await expect(
      handler.run(errors, TestConflictError, () => {
        throw new MatchCategoryMismatchError(
          'Match category cup_final is not valid for competition type season',
        );
      }),
    ).rejects.toBeInstanceOf(BadRequestReply);
    expect(errors.BAD_REQUEST).toHaveBeenCalledWith({
      message:
        'Match category cup_final is not valid for competition type season',
    });
  });

  it('translates a match event validation error into a BAD_REQUEST reply', async () => {
    await expect(
      handler.run(errors, TestConflictError, () => {
        throw new MatchEventValidationError('not a participant');
      }),
    ).rejects.toBeInstanceOf(BadRequestReply);
    expect(errors.BAD_REQUEST).toHaveBeenCalledWith({
      message: 'not a participant',
    });
    expect(errors.CONFLICT).not.toHaveBeenCalled();
  });

  it('translates a match schedule conflict error into a BAD_REQUEST reply', async () => {
    await expect(
      handler.run(errors, TestConflictError, () => {
        throw new MatchScheduleConflictError('both');
      }),
    ).rejects.toBeInstanceOf(BadRequestReply);
    expect(errors.BAD_REQUEST).toHaveBeenCalledWith({ message: 'both' });
  });

  it('translates a competition enrollment error into a BAD_REQUEST reply', async () => {
    await expect(
      handler.run(errors, TestConflictError, () => {
        throw new CompetitionEnrollmentError('coach already enrolled');
      }),
    ).rejects.toBeInstanceOf(BadRequestReply);
    expect(errors.BAD_REQUEST).toHaveBeenCalledWith({
      message: 'coach already enrolled',
    });
  });

  it('translates a trophy award recipient mismatch error into a BAD_REQUEST reply', async () => {
    await expect(
      handler.run(errors, TestConflictError, () => {
        throw new TrophyAwardRecipientMismatchError('wrong recipient');
      }),
    ).rejects.toBeInstanceOf(BadRequestReply);
    expect(errors.BAD_REQUEST).toHaveBeenCalledWith({
      message: 'wrong recipient',
    });
  });

  it('translates a trophy award competition group mismatch error into a BAD_REQUEST reply', async () => {
    await expect(
      handler.run(errors, TestConflictError, () => {
        throw new TrophyAwardCompetitionGroupMismatchError('wrong group');
      }),
    ).rejects.toBeInstanceOf(BadRequestReply);
    expect(errors.BAD_REQUEST).toHaveBeenCalledWith({
      message: 'wrong group',
    });
  });

  it('translates a trophy award granted skill error into a BAD_REQUEST reply', async () => {
    await expect(
      handler.run(errors, TestConflictError, () => {
        throw new TrophyAwardGrantedSkillError('no such skill');
      }),
    ).rejects.toBeInstanceOf(BadRequestReply);
    expect(errors.BAD_REQUEST).toHaveBeenCalledWith({
      message: 'no such skill',
    });
  });

  it('translates a bounty settlement error into a BAD_REQUEST reply', async () => {
    await expect(
      handler.run(errors, TestConflictError, () => {
        throw new BountySettlementError('bad settlement');
      }),
    ).rejects.toBeInstanceOf(BadRequestReply);
    expect(errors.BAD_REQUEST).toHaveBeenCalledWith({
      message: 'bad settlement',
    });
  });

  it('rethrows any other error untouched', async () => {
    const boom = new Error('db is down');
    await expect(
      handler.run(errors, TestConflictError, () => {
        throw boom;
      }),
    ).rejects.toBe(boom);
  });

  describe('runWithoutConflict', () => {
    it('flattens the entity and created flag on success', async () => {
      await expect(
        handler.runWithoutConflict(errors, () =>
          Promise.resolve({ entity: { id: 1, name: 'Griff' }, created: true }),
        ),
      ).resolves.toEqual({ id: 1, name: 'Griff', created: true });
    });

    it('translates a trophy award recipient mismatch into a BAD_REQUEST reply', async () => {
      await expect(
        handler.runWithoutConflict(errors, () => {
          throw new TrophyAwardRecipientMismatchError('wrong recipient');
        }),
      ).rejects.toBeInstanceOf(BadRequestReply);
      expect(errors.BAD_REQUEST).toHaveBeenCalledWith({
        message: 'wrong recipient',
      });
    });

    it('translates a trophy award granted skill error into a BAD_REQUEST reply', async () => {
      await expect(
        handler.runWithoutConflict(errors, () => {
          throw new TrophyAwardGrantedSkillError('no such skill');
        }),
      ).rejects.toBeInstanceOf(BadRequestReply);
      expect(errors.BAD_REQUEST).toHaveBeenCalledWith({
        message: 'no such skill',
      });
    });

    it('translates a missing-required-field error into a BAD_REQUEST reply', async () => {
      await expect(
        handler.runWithoutConflict(errors, () => {
          throw new MissingRequiredFieldError('missing leagueId');
        }),
      ).rejects.toBeInstanceOf(BadRequestReply);
    });

    it('translates a characteristic format mismatch into a BAD_REQUEST reply', async () => {
      await expect(
        handler.runWithoutConflict(errors, () => {
          throw new CharacteristicFormatMismatchError(
            'Rules set 5 has no Passing characteristic, but player 1:12345 supplies one',
          );
        }),
      ).rejects.toBeInstanceOf(BadRequestReply);
      expect(errors.BAD_REQUEST).toHaveBeenCalled();
    });

    it('translates a match category mismatch error into a BAD_REQUEST reply', async () => {
      await expect(
        handler.runWithoutConflict(errors, () => {
          throw new MatchCategoryMismatchError('wrong category');
        }),
      ).rejects.toBeInstanceOf(BadRequestReply);
      expect(errors.BAD_REQUEST).toHaveBeenCalledWith({
        message: 'wrong category',
      });
    });

    it('translates a match schedule conflict error into a BAD_REQUEST reply', async () => {
      await expect(
        handler.runWithoutConflict(errors, () => {
          throw new MatchScheduleConflictError('both');
        }),
      ).rejects.toBeInstanceOf(BadRequestReply);
      expect(errors.BAD_REQUEST).toHaveBeenCalledWith({ message: 'both' });
    });

    it('rethrows any other error untouched', async () => {
      await expect(
        handler.runWithoutConflict(errors, () => {
          throw new Error('db unavailable');
        }),
      ).rejects.toThrow('db unavailable');
      expect(errors.BAD_REQUEST).not.toHaveBeenCalled();
    });
  });

  it('returns one flat success entry per item, in input order', async () => {
    await expect(
      handler.runBatch(TestConflictError, [
        () =>
          Promise.resolve({ entity: { id: 1, name: 'Griff' }, created: true }),
        () =>
          Promise.resolve({ entity: { id: 2, name: 'Morg' }, created: false }),
      ]),
    ).resolves.toEqual([
      { id: 1, name: 'Griff', success: true, created: true },
      { id: 2, name: 'Morg', success: true, created: false },
    ]);
  });

  it('returns an empty array when there are no items', async () => {
    await expect(handler.runBatch(TestConflictError, [])).resolves.toEqual([]);
  });

  it('turns a conflict error into a per-item failure and keeps going', async () => {
    await expect(
      handler.runBatch(TestConflictError, [
        () => {
          throw new TestConflictError('two matches');
        },
        () =>
          Promise.resolve({ entity: { id: 2, name: 'Morg' }, created: true }),
      ]),
    ).resolves.toEqual([
      { success: false, error: 'two matches' },
      { id: 2, name: 'Morg', success: true, created: true },
    ]);
  });

  it('turns a missing-required-field error into a per-item failure', async () => {
    await expect(
      handler.runBatch(TestConflictError, [
        () => {
          throw new MissingRequiredFieldError(
            'Cannot create new eras: missing required field(s): leagueId',
          );
        },
      ]),
    ).resolves.toEqual([
      {
        success: false,
        error: 'Cannot create new eras: missing required field(s): leagueId',
      },
    ]);
  });

  it('turns a characteristic format mismatch into a failed batch item', async () => {
    const results = await handler.runBatch(TestConflictError, [
      () => {
        throw new CharacteristicFormatMismatchError(
          'Rules set 5 has no Passing',
        );
      },
    ]);

    expect(results).toEqual([
      { success: false, error: 'Rules set 5 has no Passing' },
    ]);
  });

  it('turns a match category mismatch error into a per-item failure', async () => {
    await expect(
      handler.runBatch(TestConflictError, [
        () => {
          throw new MatchCategoryMismatchError(
            'Match category cup_final is not valid for competition type season',
          );
        },
      ]),
    ).resolves.toEqual([
      {
        success: false,
        error:
          'Match category cup_final is not valid for competition type season',
      },
    ]);
  });

  it('turns a match event validation error into a per-item failure', async () => {
    await expect(
      handler.runBatch(TestConflictError, [
        () => {
          throw new MatchEventValidationError('not a participant');
        },
      ]),
    ).resolves.toEqual([{ success: false, error: 'not a participant' }]);
  });

  it('turns a match schedule conflict error into a per-item failure', async () => {
    await expect(
      handler.runBatch(TestConflictError, [
        () => {
          throw new MatchScheduleConflictError('both');
        },
      ]),
    ).resolves.toEqual([{ success: false, error: 'both' }]);
  });

  it('turns a competition enrollment error into a per-item failure', async () => {
    await expect(
      handler.runBatch(TestConflictError, [
        () => {
          throw new CompetitionEnrollmentError('coach already enrolled');
        },
      ]),
    ).resolves.toEqual([{ success: false, error: 'coach already enrolled' }]);
  });

  it('turns a trophy award recipient mismatch error into a per-item failure', async () => {
    await expect(
      handler.runBatch(TestConflictError, [
        () => {
          throw new TrophyAwardRecipientMismatchError('wrong recipient');
        },
      ]),
    ).resolves.toEqual([
      {
        success: false,
        error: 'wrong recipient',
      },
    ]);
  });

  it('turns a trophy award competition group mismatch error into a per-item failure', async () => {
    await expect(
      handler.runBatch(TestConflictError, [
        () => {
          throw new TrophyAwardCompetitionGroupMismatchError('wrong group');
        },
      ]),
    ).resolves.toEqual([
      {
        success: false,
        error: 'wrong group',
      },
    ]);
  });

  it('turns a trophy award granted skill error into a per-item failure', async () => {
    await expect(
      handler.runBatch(TestConflictError, [
        () => {
          throw new TrophyAwardGrantedSkillError('no such skill');
        },
      ]),
    ).resolves.toEqual([{ success: false, error: 'no such skill' }]);
  });

  it('turns a bounty settlement error into that item failing', async () => {
    await expect(
      handler.runBatch(TestConflictError, [
        () => {
          throw new BountySettlementError('bad settlement');
        },
      ]),
    ).resolves.toEqual([{ success: false, error: 'bad settlement' }]);
  });

  it('propagates an unknown error and abandons the remaining items', async () => {
    const boom = new Error('db is down');
    const later = vi.fn(() =>
      Promise.resolve({ entity: { id: 2, name: 'Morg' }, created: true }),
    );

    await expect(
      handler.runBatch(TestConflictError, [
        () => {
          throw boom;
        },
        later,
      ]),
    ).rejects.toBe(boom);
    expect(later).not.toHaveBeenCalled();
  });

  it('treats a shared domain error as a failure even with no conflict class', async () => {
    await expect(
      handler.runBatch(undefined, [
        () => {
          throw new MissingRequiredFieldError('missing name');
        },
      ]),
    ).resolves.toEqual([{ success: false, error: 'missing name' }]);
  });

  it('propagates a conflict error when no conflict class was supplied', async () => {
    const conflict = new TestConflictError('two matches');
    await expect(
      handler.runBatch(undefined, [
        () => {
          throw conflict;
        },
      ]),
    ).rejects.toBe(conflict);
  });

  it('runs the items sequentially in input order', async () => {
    const order: number[] = [];
    await handler.runBatch(TestConflictError, [
      async () => {
        await Promise.resolve();
        order.push(1);
        return { entity: { id: 1, name: 'Griff' }, created: true };
      },
      () => {
        order.push(2);
        return Promise.resolve({
          entity: { id: 2, name: 'Morg' },
          created: true,
        });
      },
    ]);

    expect(order).toEqual([1, 2]);
  });

  describe('runSync', () => {
    it('returns the result of a successful run untouched', async () => {
      await expect(
        handler.runSync(errors, () =>
          Promise.resolve({ positionRulesSetIds: [21] }),
        ),
      ).resolves.toEqual({ positionRulesSetIds: [21] });
      expect(errors.BAD_REQUEST).not.toHaveBeenCalled();
    });

    it('translates a characteristic format mismatch into a BAD_REQUEST reply', async () => {
      await expect(
        handler.runSync(errors, () => {
          throw new CharacteristicFormatMismatchError(
            'Rules set 5 has no Passing',
          );
        }),
      ).rejects.toBeInstanceOf(BadRequestReply);
      expect(errors.BAD_REQUEST).toHaveBeenCalledWith({
        message: 'Rules set 5 has no Passing',
      });
    });

    it('lets any other error through untouched', async () => {
      const boom = new Error('connection lost');

      await expect(
        handler.runSync(errors, () => {
          throw boom;
        }),
      ).rejects.toBe(boom);
      expect(errors.BAD_REQUEST).not.toHaveBeenCalled();
    });

    it('does not classify the other domain errors runWithoutConflict maps', async () => {
      const missing = new MissingRequiredFieldError('missing name');

      await expect(
        handler.runSync(errors, () => {
          throw missing;
        }),
      ).rejects.toBe(missing);
      expect(errors.BAD_REQUEST).not.toHaveBeenCalled();
    });

    it('maps a skill validation error to BAD_REQUEST in runSync', async () => {
      await expect(
        handler.runSync(errors, () => {
          throw new SkillValidationError('Skill 7 is not available');
        }),
      ).rejects.toBeInstanceOf(BadRequestReply);
      expect(errors.BAD_REQUEST).toHaveBeenCalledWith({
        message: 'Skill 7 is not available',
      });
    });

    it('maps a keyword validation error to BAD_REQUEST in runSync', async () => {
      await expect(
        handler.runSync(errors, () => {
          throw new KeywordValidationError(
            'Position 3 has no characteristics recorded under rules set 4, so it cannot carry keywords there',
          );
        }),
      ).rejects.toBeInstanceOf(BadRequestReply);
      expect(errors.BAD_REQUEST).toHaveBeenCalledWith({
        message:
          'Position 3 has no characteristics recorded under rules set 4, so it cannot carry keywords there',
      });
    });

    it.each([
      [
        'the shared base class',
        new SyncBatchValidationError('Entry 3 is not valid'),
      ],
      [
        'a skill validation error',
        new SkillValidationError('Entry 3 is not valid'),
      ],
      [
        'a keyword validation error',
        new KeywordValidationError('Entry 3 is not valid'),
      ],
      [
        'an SPP award value validation error',
        new SppAwardValueValidationError('Entry 3 is not valid'),
      ],
      [
        'an advancement cost validation error',
        new AdvancementCostValidationError('Entry 3 is not valid'),
      ],
      [
        'a position validation error',
        new PositionValidationError('Entry 3 is not valid'),
      ],
      [
        'a position skill category validation error',
        new PositionSkillCategoryValidationError('Entry 3 is not valid'),
      ],
    ])('maps %s to BAD_REQUEST', async (_label, error) => {
      await expect(
        handler.runSync(errors, () => {
          throw error;
        }),
      ).rejects.toBeInstanceOf(BadRequestReply);
      expect(errors.BAD_REQUEST).toHaveBeenCalledWith({
        message: 'Entry 3 is not valid',
      });
    });
  });

  describe('runManualImportBatchRecord', () => {
    it('returns the result untouched on success', async () => {
      const recorded = { batch: { name: '001' }, created: true };

      await expect(
        handler.runManualImportBatchRecord(errors, () =>
          Promise.resolve(recorded),
        ),
      ).resolves.toBe(recorded);
    });

    it('translates a content mismatch into a CONFLICT reply', async () => {
      await expect(
        handler.runManualImportBatchRecord(errors, () => {
          throw new ManualImportBatchContentMismatchError('edited');
        }),
      ).rejects.toBeInstanceOf(ConflictReply);
      expect(errors.CONFLICT).toHaveBeenCalledWith({ message: 'edited' });
    });

    it('lets any other failure propagate untouched', async () => {
      const failure = new Error('database down');

      await expect(
        handler.runManualImportBatchRecord(errors, () => {
          throw failure;
        }),
      ).rejects.toBe(failure);
      expect(errors.CONFLICT).not.toHaveBeenCalled();
    });
  });
});

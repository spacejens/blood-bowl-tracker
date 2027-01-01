import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { AwardsParserService } from './awards-parser.service';
import { TpIdShapeService } from './tp-id-shape.service';

describe('AwardsParserService', () => {
  let service: AwardsParserService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [AwardsParserService, TpIdShapeService],
    }).compile();
    service = moduleRef.get(AwardsParserService);
  });

  it('parses every award across every category, keeping the roster id', () => {
    const content = {
      '6196': [
        {
          id: 8409,
          awardType: 1,
          inscription: { roster: { id: 24070 }, players: [] },
        },
        {
          id: 8410,
          awardType: 2,
          inscription: { roster: { id: 24801 } },
        },
      ],
      '6197': [
        {
          id: 9000,
          awardType: 200,
          name: 'Wooden Spoon',
          inscription: { roster: { id: 31 } },
        },
      ],
    };

    expect(service.parse(content)).toEqual([
      { id: 8409, awardType: 1, rosterId: '24070' },
      { id: 8410, awardType: 2, rosterId: '24801' },
      { id: 9000, awardType: 200, name: 'Wooden Spoon', rosterId: '31' },
    ]);
  });

  it('parses an unknown awardType as-is', () => {
    const content = {
      '1': [{ id: 1, awardType: 999, inscription: { roster: { id: 2 } } }],
    };

    expect(service.parse(content)).toEqual([
      { id: 1, awardType: 999, rosterId: '2' },
    ]);
  });

  it('reads a new-format award: inscription id, old numeric roster id', () => {
    const content = {
      '26674': [
        {
          id: 26540,
          awardType: 1,
          inscription: {
            id: 240132,
            roster: { id: 220540, imageFile: '220540_x3_2ytqr45g0a33.avif' },
          },
        },
      ],
    };

    expect(service.parse(content)).toEqual([
      { id: 26540, awardType: 1, rosterId: '220540', inscriptionId: 240132 },
    ]);
  });

  it('falls back to the image-file id when the roster id is a UUID', () => {
    const content = {
      '1': [
        {
          id: 1,
          awardType: 1,
          inscription: {
            roster: {
              id: 'bdc37d92-e867-4968-b3aa-ced1ff984414',
              imageFile: '220540_x3_2ytqr45g0a33.avif',
            },
          },
        },
      ],
    };

    expect(service.parse(content)).toEqual([
      {
        id: 1,
        awardType: 1,
        rosterId: 'bdc37d92-e867-4968-b3aa-ced1ff984414',
        fallbackRosterId: '220540',
      },
    ]);
  });

  it('returns an empty list for a file with no awards', () => {
    expect(service.parse({})).toEqual([]);
    expect(service.parse({ '6196': [] })).toEqual([]);
  });

  it('skips awards without a winner, keeping the won ones', () => {
    const content = {
      '6196': [
        { id: 1, awardType: 1, goldPrize: 0 },
        { id: 2, awardType: 2, inscription: { roster: { id: 24801 } } },
      ],
      '6197': [{ id: 3, awardType: 1, goldPrize: 0 }],
    };

    expect(service.parse(content)).toEqual([
      { id: 2, awardType: 2, rosterId: '24801' },
    ]);
  });

  it('returns an empty list when no award has a winner', () => {
    const content = {
      '6196': [
        { id: 1, awardType: 1, goldPrize: 0 },
        { id: 2, awardType: 2, goldPrize: 0 },
      ],
    };

    expect(service.parse(content)).toEqual([]);
  });

  it('still validates an award without a winner', () => {
    const content = { '6196': [{ id: 1, awardType: 'first', goldPrize: 0 }] };

    expect(() => service.parse(content)).toThrow(
      /Invalid TP awards JSON:.*awardType/v,
    );
  });

  it('throws naming the failing field on a shape mismatch', () => {
    const content = { '6196': [{ id: 1, awardType: 1, inscription: {} }] };

    expect(() => service.parse(content)).toThrow(
      /Invalid TP awards JSON:.*roster/v,
    );
  });

  it('throws when the body is not an object of award arrays', () => {
    expect(() => service.parse([])).toThrow(/Invalid TP awards JSON/v);
    expect(() => service.parse(null)).toThrow(/Invalid TP awards JSON/v);
  });
});

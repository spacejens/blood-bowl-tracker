import { LenientPropertyService } from '@blood-bowl-tracker/review-harness';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { TpAttributeModifiersReaderService } from './tp-attribute-modifiers-reader.service';

const ZERO = { MA: 0, ST: 0, AG: 0, PA: 0, AV: 0 };

describe('TpAttributeModifiersReaderService', () => {
  let service: TpAttributeModifiersReaderService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      // LenientPropertyService is pure and dependency-free, so passed real.
      providers: [TpAttributeModifiersReaderService, LenientPropertyService],
    }).compile();
    service = moduleRef.get(TpAttributeModifiersReaderService);
  });

  it('says a roster states modifiers when any one entry has the list', () => {
    expect(
      service.statedBy([{ id: 1 }, { id: 2, attributeModifiers: [] }]),
    ).toBe(true);
  });

  it('says a roster does not when no entry has a list', () => {
    expect(
      service.statedBy([{ id: 1 }, null, { attributeModifiers: 'MA' }]),
    ).toBe(false);
    expect(service.statedBy([])).toBe(false);
  });

  it('counts improvements and reductions separately, never netted', () => {
    expect(
      service.countsOf({
        attributeModifiers: [
          { attribute: 'MA', value: 1 },
          { attribute: 'MA', value: 1 },
          { attribute: 'MA', value: -1 },
          { attribute: 'PA', value: -1 },
        ],
      }),
    ).toEqual({
      improvements: { ...ZERO, MA: 2 },
      reductions: { ...ZERO, MA: 1, PA: 1 },
    });
  });

  it('counts nothing for an entry without the list', () => {
    expect(service.countsOf({ id: 1 })).toEqual({
      improvements: ZERO,
      reductions: ZERO,
    });
  });

  it('leaves out entries it cannot read', () => {
    expect(
      service.countsOf({
        attributeModifiers: [
          null,
          { attribute: 'XX', value: 1 },
          { attribute: 'MA', value: 2 },
          { value: 1 },
          { attribute: 'AV', value: 1 },
        ],
      }),
    ).toEqual({ improvements: { ...ZERO, AV: 1 }, reductions: ZERO });
  });
});

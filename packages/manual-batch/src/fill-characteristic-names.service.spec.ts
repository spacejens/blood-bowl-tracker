import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { FillCharacteristicNamesService } from './fill-characteristic-names.service';

describe('FillCharacteristicNamesService', () => {
  let service: FillCharacteristicNamesService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [FillCharacteristicNamesService],
    }).compile();
    service = moduleRef.get(FillCharacteristicNamesService);
  });

  it('names the values of a contract line as a batch file does', () => {
    expect(
      service.toBatchNames({
        move: 6,
        strength: 3,
        agility: 4,
        passing: null,
        armour: 9,
      }),
    ).toEqual({ ma: 6, st: 3, ag: 4, pa: null, av: 9 });
  });

  it("names a batch entry's characteristics as the contract does", () => {
    expect(
      service.toContractLine({ ma: 6, st: 3, ag: 4, pa: 5, av: 9 }),
    ).toEqual({ move: 6, strength: 3, agility: 4, passing: 5, armour: 9 });
  });

  it('keeps a Passing of 0', () => {
    expect(
      service.toContractLine({ ma: 6, st: 3, ag: 4, pa: 0, av: 9 }).passing,
    ).toBe(0);
  });

  it('turns a left-out Passing into null', () => {
    expect(
      service.toContractLine({ ma: 6, st: 3, ag: 4, av: 9 }).passing,
    ).toBeNull();
  });
});

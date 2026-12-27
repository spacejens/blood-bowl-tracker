import {
  CHARACTERISTIC_FORMATS,
  PLAYER_CHARACTERISTICS,
} from '@blood-bowl-tracker/domain-enums';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { CharacteristicDirectionService } from './characteristic-direction.service';

/** Every pair for which a lower value is better; all others are higher. */
const LOWER_IS_BETTER = new Set([
  'AG plus',
  'AG plus_zero_legal',
  'PA plus',
  'PA plus_zero_legal',
]);

describe('CharacteristicDirectionService', () => {
  let service: CharacteristicDirectionService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [CharacteristicDirectionService],
    }).compile();
    service = moduleRef.get(CharacteristicDirectionService);
  });

  it.each(
    PLAYER_CHARACTERISTICS.flatMap((characteristic) =>
      CHARACTERISTIC_FORMATS.map((format) => ({ characteristic, format })),
    ),
  )(
    'reads $characteristic under $format the right way round',
    ({ characteristic, format }) => {
      expect(service.lowerIsBetter(characteristic, format)).toBe(
        LOWER_IS_BETTER.has(`${characteristic} ${format}`),
      );
    },
  );
});

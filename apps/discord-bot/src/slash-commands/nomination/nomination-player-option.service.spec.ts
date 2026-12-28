import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { OptionIdService } from '../option-id.service';
import { NominationPlayerOptionService } from './nomination-player-option.service';

describe('NominationPlayerOptionService', () => {
  let service: NominationPlayerOptionService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [NominationPlayerOptionService, OptionIdService],
    }).compile();
    service = moduleRef.get(NominationPlayerOptionService);
  });

  it('reads back what it wrote', () => {
    const option = { competitionId: 32, playerId: 7 };

    expect(service.format(option)).toBe('32:7');
    expect(service.parse('32:7')).toEqual(option);
  });

  it.each(['', '32', '32:', ':7', '32:7:1', 'Griff', '32:Griff', '0:7'])(
    'reads %j as no player',
    (value) => {
      expect(service.parse(value)).toBeUndefined();
    },
  );
});

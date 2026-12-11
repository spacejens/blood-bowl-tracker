import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { BountyOptionIdService } from './bounty-option-id.service';

describe('BountyOptionIdService', () => {
  let service: BountyOptionIdService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [BountyOptionIdService],
    }).compile();
    service = moduleRef.get(BountyOptionIdService);
  });

  it('parses an autocomplete id', () => {
    expect(service.parse('42')).toBe(42);
  });

  it.each(['', 'Grim', '1.5', '0', '-3'])(
    'reads %j, typed instead of picked, as no id',
    (value) => {
      expect(service.parse(value)).toBeUndefined();
    },
  );
});

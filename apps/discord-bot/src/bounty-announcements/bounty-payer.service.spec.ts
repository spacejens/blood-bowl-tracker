import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { BountyPayerService } from './bounty-payer.service';

describe('BountyPayerService', () => {
  let service: BountyPayerService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [BountyPayerService],
    }).compile();
    service = moduleRef.get(BountyPayerService);
  });

  it('names a known paying team as written', () => {
    expect(service.name('Reavers')).toBe('Reavers');
  });

  it('calls an unknown payer a mysterious stranger', () => {
    expect(service.name(null)).toBe('a mysterious stranger');
  });
});

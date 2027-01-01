import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { TpUuidSpellingService } from './tp-uuid-spelling.service';

describe('TpUuidSpellingService', () => {
  let service: TpUuidSpellingService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [TpUuidSpellingService],
    }).compile();
    service = moduleRef.get(TpUuidSpellingService);
  });

  it('hyphenates a UUID written without hyphens', () => {
    expect(service.hyphenate('2fcc344e9a184cd49e01b588726f23ea')).toBe(
      '2fcc344e-9a18-4cd4-9e01-b588726f23ea',
    );
  });

  it.each([
    ['a hyphenated UUID', '2fcc344e-9a18-4cd4-9e01-b588726f23ea'],
    ['a numeric id', '163386'],
    ['31 hex digits', '2fcc344e9a184cd49e01b588726f23e'],
    ['33 hex digits', '2fcc344e9a184cd49e01b588726f23eaa'],
  ])('returns %s as given', (_label, id) => {
    expect(service.hyphenate(id)).toBe(id);
  });
});

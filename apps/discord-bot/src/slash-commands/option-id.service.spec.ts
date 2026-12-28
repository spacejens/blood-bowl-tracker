import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { OptionIdService } from './option-id.service';

describe('OptionIdService', () => {
  let service: OptionIdService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [OptionIdService],
    }).compile();
    service = moduleRef.get(OptionIdService);
  });

  it('parses an autocomplete id', () => {
    expect(service.parse('42')).toBe(42);
  });

  it('accepts the largest integer id', () => {
    expect(service.parse('2147483647')).toBe(2_147_483_647);
  });

  it.each([
    '',
    'Grim',
    '1.5',
    '0',
    '-3',
    '1e3',
    ' 7 ',
    '0x10',
    '007',
    '99999999999',
    '2147483648',
  ])('reads %j, typed instead of picked, as no id', (value) => {
    expect(service.parse(value)).toBeUndefined();
  });
});

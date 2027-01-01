import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { TeamNameCasingService } from './team-name-casing.service';

describe('TeamNameCasingService', () => {
  let service: TeamNameCasingService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [TeamNameCasingService],
    }).compile();
    service = moduleRef.get(TeamNameCasingService);
  });

  it.each([
    ['several words', 'BEEFCAKE BULLIES', 'Beefcake Bullies'],
    ['small words', 'LORDS OF THE PIT', 'Lords Of The Pit'],
    ['a hyphen', 'FBG-FINLIR!', 'Fbg-Finlir!'],
    ['an apostrophe and a digit', "ORC'S 1ST", "Orc's 1st"],
    ['a curly apostrophe', 'ORC’S', 'Orc’s'],
    ['a letter after an apostrophe', "O'BRIEN", "O'brien"],
    ['accented letters', 'ÅÄÖ ÖRNAR', 'Åäö Örnar'],
    ['a combining accent', 'E\u0301LAN', 'E\u0301lan'],
    ['a single letter', 'X', 'X'],
    ['a quoted word', "THE 'BIG' ONES", "The 'Big' Ones"],
    ['a leading apostrophe', "('ERE WE GO)", "('Ere We Go)"],
  ])(
    'capitalises each word of an all-caps name with %s',
    (_, name, expected) => {
      expect(service.normalize(name)).toBe(expected);
    },
  );

  it.each([
    ['mixed case', 'Da BOYZ'],
    ['a single lower-case letter', 'SKF STARs'],
    ['all lower case', '40 grinders'],
    ['no letters', '1234 !?'],
    ['letters without case', '竜の牙'],
  ])('keeps a name with %s as written', (_, name) => {
    expect(service.normalize(name)).toBe(name);
  });
});

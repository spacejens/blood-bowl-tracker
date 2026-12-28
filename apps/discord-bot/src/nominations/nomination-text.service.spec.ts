import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { NominationTextService } from './nomination-text.service';

describe('NominationTextService', () => {
  let service: NominationTextService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [NominationTextService],
    }).compile();
    service = moduleRef.get(NominationTextService);
  });

  it('puts a reason on one line', () => {
    expect(service.reason(' Three\n\n# touchdowns \t today ')).toBe(
      'Three # touchdowns today',
    );
  });

  it('names a match with the date it was played', () => {
    expect(service.match('Final', new Date('2026-12-01T18:00:00Z'))).toBe(
      'Final (2026-12-01)',
    );
  });

  it('titles a post with the player and the competition', () => {
    expect(service.postTitle('Griff', 'Major Season 32')).toBe(
      'Griff (Major Season 32)',
    );
  });

  it('keeps a title that is exactly as long as Discord allows', () => {
    const name = 'x'.repeat(96);

    expect(service.postTitle(name, 'S')).toBe(`${name} (S)`);
  });

  it('cuts a longer title without splitting a character', () => {
    const title = service.postTitle('🏈'.repeat(101), 'S');

    expect(title).toBe(`${'🏈'.repeat(99)}…`);
  });
});

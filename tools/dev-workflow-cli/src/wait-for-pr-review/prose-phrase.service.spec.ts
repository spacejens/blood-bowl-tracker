import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { ProsePhraseService } from './prose-phrase.service';

const PHRASE = /rate limit/iv;

describe('ProsePhraseService', () => {
  let service: ProsePhraseService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [ProsePhraseService],
    }).compile();
    service = moduleRef.get(ProsePhraseService);
  });

  it('matches a phrase in prose', () => {
    expect(service.hasProsePhrase('You hit the Rate Limit.', PHRASE)).toBe(
      true,
    );
  });

  it('ignores a phrase inside an inline code span', () => {
    expect(
      service.hasProsePhrase('Branch `fix-rate limit` pushed.', PHRASE),
    ).toBe(false);
  });

  it('ignores a phrase inside a fenced code block', () => {
    expect(
      service.hasProsePhrase('Before\n```\nrate limit\n```\nAfter', PHRASE),
    ).toBe(false);
  });

  it('gives the same answer when called twice with the same input', () => {
    const text = 'rate limit `x` and ```\ny\n``` rate limit';
    expect(service.hasProsePhrase(text, PHRASE)).toBe(true);
    expect(service.hasProsePhrase(text, PHRASE)).toBe(true);
  });
});

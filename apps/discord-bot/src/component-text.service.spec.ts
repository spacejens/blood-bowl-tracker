import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  ComponentTextService,
  MAX_OPTION_TEXT_LENGTH,
} from './component-text.service';

/** Discord rejects an empty label; a zero-width space renders as blank but validates. */
const BLANK_LABEL = '\u200b';

describe('ComponentTextService', () => {
  let service: ComponentTextService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [ComponentTextService],
    }).compile();
    service = moduleRef.get(ComponentTextService);
  });

  it('allows 100 units in a select option', () => {
    expect(MAX_OPTION_TEXT_LENGTH).toBe(100);
  });

  it.each([
    ['', BLANK_LABEL],
    ['   ', BLANK_LABEL],
    ['  Bob  ', 'Bob'],
    ['Bob', 'Bob'],
  ])('resolves the label %j to %j', (label, expected) => {
    expect(service.resolveLabel(label)).toBe(expected);
  });

  it.each([
    ['keeps text at the limit', 'aaaaa', 'aaaaa'],
    ['cuts longer text', 'aaaaaa', 'aaaa…'],
    ['counts UTF-16 units', '🏈🏈🏈', '🏈🏈…'],
    ['never splits a surrogate pair', 'aaa🏈a', 'aaa…'],
  ])('%s', (unused, text, expected) => {
    expect(service.fitText(text, 5)).toBe(expected);
  });
});

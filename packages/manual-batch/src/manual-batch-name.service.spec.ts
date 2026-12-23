import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { ManualBatchNameService } from './manual-batch-name.service';

describe('ManualBatchNameService', () => {
  let service: ManualBatchNameService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [ManualBatchNameService],
    }).compile();
    service = moduleRef.get(ManualBatchNameService);
  });

  it('parses a batch name into its number and slug', () => {
    expect(service.parse('002-initial-cleanup')).toEqual({
      number: 2,
      slug: 'initial-cleanup',
    });
  });

  it.each(['2-x', '002-Bad', '002-', '002-a--b', 'x002-a', '1002-a'])(
    'returns undefined for %s',
    (name) => {
      expect(service.parse(name)).toBeUndefined();
    },
  );

  it('formats a number and slug with a three-digit number', () => {
    expect(service.format(7, 'tp-low-spp-player-fills')).toBe(
      '007-tp-low-spp-player-fills',
    );
  });

  it('rejects a number that does not fit three digits', () => {
    expect(() => service.format(1000, 'x')).toThrow(
      'Batch number 1000 does not fit three digits',
    );
  });

  it.each([
    [0, '000-x'],
    [999, '999-x'],
  ])('formats the boundary number %i', (number, expected) => {
    expect(service.format(number, 'x')).toBe(expected);
  });

  it.each([-1, 1.5])('rejects the batch number %s', (number) => {
    expect(() => service.format(number, 'x')).toThrow(
      `Batch number ${number} does not fit three digits`,
    );
  });

  it('rejects a slug that is not lowercase hyphenated', () => {
    expect(() => service.format(3, 'Bad Slug')).toThrow(
      'Batch slug "Bad Slug" is not lowercase hyphenated',
    );
  });

  it('rejects a slug whose valid prefix is followed by an invalid part', () => {
    expect(() => service.format(3, 'ok-Bad')).toThrow(
      'Batch slug "ok-Bad" is not lowercase hyphenated',
    );
  });
});

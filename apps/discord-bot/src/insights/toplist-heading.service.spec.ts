import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { ToplistHeadingService } from './toplist-heading.service';

const COPY = { headline: 'Living legends', description: 'Players ranked.' };

describe('ToplistHeadingService', () => {
  let service: ToplistHeadingService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [ToplistHeadingService],
    }).compile();
    service = moduleRef.get(ToplistHeadingService);
  });

  it('titles the embed with headline and phrase, and puts the sentence above the rows', () => {
    expect(
      service.apply(
        { embeds: [{ description: '1. Griff — 9' }], components: [] },
        COPY,
        'in GBBL',
      ),
    ).toEqual({
      embeds: [
        {
          title: 'Living legends in GBBL',
          description: 'Players ranked.\n\n1. Griff — 9',
        },
      ],
      components: [],
    });
  });

  it('shows the bare headline without a phrase', () => {
    expect(service.apply({ embeds: [{ description: 'rows' }] }, COPY)).toEqual({
      embeds: [
        { title: 'Living legends', description: 'Players ranked.\n\nrows' },
      ],
    });
  });

  it('shows only the sentence when the embed has no description', () => {
    expect(service.apply({ embeds: [{}] }, COPY)).toEqual({
      embeds: [{ title: 'Living legends', description: 'Players ranked.' }],
    });
  });

  it('changes only the first embed', () => {
    expect(
      service.apply(
        { embeds: [{ description: 'a' }, { description: 'b' }] },
        COPY,
      ),
    ).toEqual({
      embeds: [
        { title: 'Living legends', description: 'Players ranked.\n\na' },
        { description: 'b' },
      ],
    });
  });

  it('leaves a plain string and a reply without embeds unchanged', () => {
    expect(service.apply('timed out', COPY, 'in GBBL')).toBe('timed out');
    expect(service.apply({ content: 'x' }, COPY, 'in GBBL')).toEqual({
      content: 'x',
    });
  });
});

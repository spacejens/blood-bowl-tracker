import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TpFeedAdvancementParserService } from './tp-feed-advancement-parser.service';
import { TpFeedClassifierService } from './tp-feed-classifier.service';
import { TpFeedParserService } from './tp-feed-parser.service';
import {
  competitionNewsMessage,
  sampleMessage,
} from './tp-feed-samples.test-helpers';

describe('TpFeedParserService competition news', () => {
  let service: TpFeedParserService;
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    warn = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    // The advancement parser and the classifier are pure and dependency-free,
    // so they are passed real, as in tp-feed-parser.service.spec.ts.
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpFeedParserService,
        TpFeedAdvancementParserService,
        TpFeedClassifierService,
      ],
    }).compile();
    service = moduleRef.get(TpFeedParserService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('parses a competition news post, keeping only its news page link', () => {
    expect(service.parse(competitionNewsMessage())).toEqual({
      status: 'event',
      event: {
        kind: 'competition-news',
        link: 'https://tourplay.net/en/blood-bowl/tloeg-blood-bowl-league-sasong-31/news',
      },
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it('parses a news post whatever its headline says', () => {
    expect(
      service.parse(
        sampleMessage({
          title: ':loudspeaker:  Special rules this season',
          url: 'https://tourplay.net/en/blood-bowl/s31/news',
        }),
      ),
    ).toEqual({
      status: 'event',
      event: {
        kind: 'competition-news',
        link: 'https://tourplay.net/en/blood-bowl/s31/news',
      },
    });
  });

  it('ignores a loudspeaker post of an ignored shape rather than importing it', () => {
    expect(
      service.parse(
        sampleMessage({
          title: ':loudspeaker:  Registration confirmed',
          url: 'https://tourplay.net/en/blood-bowl/s31/news',
        }),
      ),
    ).toEqual({ status: 'ignored' });
  });

  it.each([
    ['no link', undefined],
    ['an empty link', ''],
  ])('warns and reports unrecognized when a news post has %s', (_name, url) => {
    const result = service.parse(
      sampleMessage({
        title: ':loudspeaker:  Spelschema Säsong 31',
        ...(url === undefined ? {} : { url }),
      }),
    );

    expect(result).toEqual({ status: 'unrecognized' });
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('competition-news'),
    );
  });
});

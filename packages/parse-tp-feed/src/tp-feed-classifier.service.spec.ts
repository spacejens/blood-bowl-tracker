import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { TpFeedClassifierService } from './tp-feed-classifier.service';
import type { TpFeedEmbedLike } from './tp-feed-embed';
import type { TpFeedMessageInput } from './tp-feed-message-input';

function webhookMessage(embed: TpFeedEmbedLike): TpFeedMessageInput {
  return { id: '1', fromWebhook: true, embed };
}

describe('TpFeedClassifierService', () => {
  let service: TpFeedClassifierService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [TpFeedClassifierService],
    }).compile();
    service = moduleRef.get(TpFeedClassifierService);
  });

  it('classifies a message not posted by a webhook as not a notification', () => {
    expect(
      service.classify({
        id: '1',
        fromWebhook: false,
        embed: { author: { name: 'New skill/characteristic' } },
      }),
    ).toBe('not-a-notification');
  });

  it('classifies a webhook message without an embed as not a notification', () => {
    expect(
      service.classify({ id: '1', fromWebhook: true, embed: undefined }),
    ).toBe('not-a-notification');
  });

  it.each([
    [':football:  1 min - Start of match', 'match-start'],
    [':checkered_flag:  End of the match', 'match-end'],
    [':trophy:  Award Overall Champion!', 'competition-trophy'],
    [':loudspeaker:  Spelschema Säsong 31', 'competition-news'],
    [':calendar_spiral:  Match scheduled', 'match-scheduled'],
    [':loudspeaker:  Match scheduled', 'match-scheduled'],
    [':tickets: Registration confirmed', 'ignored'],
    [':loudspeaker:  Registration confirmed', 'ignored'],
  ])('classifies the title %s as %s', (title, expected) => {
    expect(service.classify(webhookMessage({ title }))).toBe(expected);
  });

  it.each([
    ['New skill/characteristic', 'new-skill-or-characteristic'],
    ['Hired', 'hired'],
    ['Hired Journeyman', 'hired'],
    ['Fired', 'fired'],
    ['Temporarily retired', 'temporarily-retired'],
    ['Match Event', 'ignored'],
  ])('classifies the author %s as %s', (name, expected) => {
    expect(service.classify(webhookMessage({ author: { name } }))).toBe(
      expected,
    );
  });

  it('lets a title kind win over the author', () => {
    expect(
      service.classify(
        webhookMessage({
          title: ':football:  1 min - Start of match',
          author: { name: 'New skill/characteristic' },
        }),
      ),
    ).toBe('match-start');
  });

  it.each([
    ['Match scheduled', 'match-scheduled'],
    ['Registration confirmed', 'ignored'],
  ])('lets the title %s win over an advancement author', (title, expected) => {
    expect(
      service.classify(
        webhookMessage({
          title,
          author: { name: 'New skill/characteristic' },
        }),
      ),
    ).toBe(expected);
  });

  it('classifies an embed of no known kind as unrecognized', () => {
    expect(
      service.classify(
        webhookMessage({
          title: ':tada:  League promotion',
          author: { name: 'League' },
        }),
      ),
    ).toBe('unrecognized');
  });

  it('classifies an embed with neither title nor author as unrecognized', () => {
    expect(service.classify(webhookMessage({}))).toBe('unrecognized');
  });
});

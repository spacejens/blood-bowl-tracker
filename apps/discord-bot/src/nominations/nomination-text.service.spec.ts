import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { GRIFF_CONTEXT } from './nomination.test-helpers';
import {
  MAX_NOMINATION_REASON_LENGTH,
  NominationTextService,
} from './nomination-text.service';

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

  it.each([
    ['[rules](https://evil.example)', '\\[rules](https://evil.example)'],
    [
      '[a](https://a.example) [b](https://b.example)',
      '\\[a](https://a.example) \\[b](https://b.example)',
    ],
    ['\\[a](https://a.example)', '\\\\\\[a](https://a.example)'],
    ['**big**\nhit', '\\*\\*big\\*\\* hit'],
  ])('keeps %j from rendering as markdown', (reason, escaped) => {
    expect(service.markdownReason(reason)).toBe(escaped);
  });

  it.each([
    ['# Big hit', '\\# Big hit'],
    ['### Big hit', '\\### Big hit'],
    ['-# whispered', '\\-# whispered'],
    ['> quoted', '\\> quoted'],
    ['>>> quoted', '\\>>> quoted'],
    ['- a block', '\\- a block'],
    ['+ a touchdown', '\\+ a touchdown'],
    ['1. in the league', '1\\. in the league'],
    ['\n # Big hit', '\\# Big hit'],
  ])('shows the leading block marker of %j as written', (reason, escaped) => {
    expect(service.markdownReason(reason)).toBe(escaped);
  });

  it.each(['#1 blitzer', '-2 armour', '2.5 kills', 'Scored - twice'])(
    'leaves %j, which starts no block, as it is',
    (reason) => {
      expect(service.markdownReason(reason)).toBe(reason);
    },
  );

  it('cuts a list title to what an embed allows', () => {
    expect(service.listTitle('S')).toBe('Nominations for S');
    expect(service.listTitle('x'.repeat(300))).toBe(
      `Nominations for ${'x'.repeat(239)}…`,
    );
  });

  it('keeps a reason that is exactly as long as allowed', () => {
    const reason = 'x'.repeat(500);

    expect(MAX_NOMINATION_REASON_LENGTH).toBe(500);
    expect(service.cutReason(reason)).toBe(reason);
  });

  it('cuts a longer reason', () => {
    expect(service.cutReason('x'.repeat(501))).toBe(`${'x'.repeat(499)}…`);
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

  it('titles an announcement within what Discord allows', () => {
    expect(service.announcementTitle('Last call', 'S')).toBe('Last call: S');
    expect(service.announcementTitle('Last call', 'x'.repeat(100))).toBe(
      `Last call: ${'x'.repeat(88)}…`,
    );
  });

  it('shows a deadline in the reader’s own time zone', () => {
    expect(service.deadline(new Date('2026-12-29T12:00:00Z'))).toBe(
      '<t:1798545600:f> (<t:1798545600:R>)',
    );
  });

  it('cuts a menu text to what Discord allows', () => {
    expect(service.optionText('x'.repeat(100))).toBe('x'.repeat(100));
    expect(service.optionText('x'.repeat(101))).toBe(`${'x'.repeat(99)}…`);
  });

  it('places a player by position and team', () => {
    expect(service.playerContext(GRIFF_CONTEXT)).toBe(
      'Blitzer, Reikland Reavers',
    );
  });
});

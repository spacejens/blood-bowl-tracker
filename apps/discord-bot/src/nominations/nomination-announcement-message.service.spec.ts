import type { DueNominationAnnouncement } from '@blood-bowl-tracker/game-data';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { NominationAnnouncementMessageService } from './nomination-announcement-message.service';
import { NominationTextService } from './nomination-text.service';

const named = { competitionId: 32, competitionName: 'Major_Season_32' };
const graceEndsAt = new Date('2026-12-28T14:00:00Z');

describe('NominationAnnouncementMessageService', () => {
  let service: NominationAnnouncementMessageService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [NominationAnnouncementMessageService, NominationTextService],
    }).compile();
    service = moduleRef.get(NominationAnnouncementMessageService);
  });

  it.each<[DueNominationAnnouncement, string, string]>([
    [
      { kind: 'opening', ...named },
      'Nominations open: Major_Season_32',
      'Nominations for **Major\\_Season\\_32** are now open. Nominate a player with `/nominate`.',
    ],
    [
      { kind: 'last_call', ...named, graceEndsAt },
      'Last call: Major_Season_32',
      'Last call for **Major\\_Season\\_32** nominations: get your final ones in before voting starts <t:1798466400:f> (<t:1798466400:R>). Nominate a player with `/nominate`.',
    ],
    [
      { kind: 'late_opening', ...named, graceEndsAt },
      'Nominations open: Major_Season_32',
      'Nominations for **Major\\_Season\\_32** are now open, but not for long: voting starts <t:1798466400:f> (<t:1798466400:R>). Nominate a player with `/nominate`.',
    ],
  ])(
    'words $kind and lets it notify nobody',
    (announcement, title, content) => {
      expect(service.title(announcement)).toBe(title);
      expect(service.build(announcement)).toEqual({
        content,
        allowed_mentions: { parse: [] },
      });
    },
  );

  it('keeps a competition name from rendering as a disguised link', () => {
    expect(
      service.build({
        kind: 'opening',
        competitionId: 32,
        competitionName: '[a](https://a.example) [b](https://b.example)',
      }).content,
    ).toBe(
      'Nominations for **\\[a](https://a.example) \\[b](https://b.example)** are now open. Nominate a player with `/nominate`.',
    );
  });
});

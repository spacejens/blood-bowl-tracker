import type { DueNominationAnnouncement } from '@blood-bowl-tracker/game-data';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { ComponentType } from 'discord.js';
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

  describe('a result', () => {
    const result = {
      kind: 'result',
      competitionId: 32,
      competitionName: 'Season 32',
      afterRevote: false,
      winners: ['Griff'],
      candidates: [
        { playerId: 9, playerName: 'Anna', votes: 0 },
        { playerId: 7, playerName: 'Griff', votes: 2 },
        { playerId: 8, playerName: 'Zara', votes: 1 },
      ],
    } satisfies DueNominationAnnouncement;

    const text = (announcement: DueNominationAnnouncement): string => {
      const [container] = defined(service.build(announcement).components);
      if (container?.type !== ComponentType.Container) {
        throw new Error('Expected a container');
      }
      const [display] = container.components;
      if (display?.type !== ComponentType.TextDisplay) {
        throw new Error('Expected text');
      }
      return display.content;
    };

    it('names the winner and every candidate’s votes, most first', () => {
      expect(text(result)).toBe(
        [
          '## 🏆 Season MVP of Season 32',
          '**Griff** wins the vote!',
          '',
          '- Griff: 2 votes',
          '- Zara: 1 vote',
          '- Anna: 0 votes',
        ].join('\n'),
      );
      expect(service.build(result).allowed_mentions).toEqual({ parse: [] });
      expect(service.title(result)).toBe('Season MVP: Season 32');
    });

    it('names everyone who shares the award after a re-vote', () => {
      expect(
        text({ ...result, afterRevote: true, winners: ['Griff', 'Zara'] }),
      ).toContain('**Griff** and **Zara** share the award after a re-vote!');
    });

    it('stays within one message, however many candidates there are', () => {
      const candidates = Array.from({ length: 300 }, (_, index) => ({
        playerId: index,
        playerName: `${index} ${'*'.repeat(100)}`,
        votes: 0,
      }));

      const content = text({
        ...result,
        winners: candidates.map((candidate) => candidate.playerName),
        candidates,
      });

      expect(content.length).toBeLessThanOrEqual(4000);
      expect(content).toContain('300 players share the award');
      expect(content).toMatch(/- and \d+ more$/v);
    });
  });
});

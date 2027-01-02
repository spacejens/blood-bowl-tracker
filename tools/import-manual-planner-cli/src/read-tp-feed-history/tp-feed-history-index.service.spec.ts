import type { TpFeedAdvancement } from '@blood-bowl-tracker/parse-tp-feed';
import {
  TpFeedAdvancementParserService,
  TpFeedClassifierService,
  TpFeedParserService,
} from '@blood-bowl-tracker/parse-tp-feed';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { SnowflakeOrderService } from './snowflake-order.service';
import { TpFeedHistoryIndexService } from './tp-feed-history-index.service';
import type { TpFeedMessage } from './tp-feed-message.schema';

const GUILD = '111';
const CHANNEL = '222';
const TIMESTAMP = '2026-01-01T00:00:00.000+00:00';

function advancementMessage(
  id: string,
  extra: Partial<TpFeedMessage> = {},
): TpFeedMessage {
  return {
    id,
    timestamp: TIMESTAMP,
    webhook_id: '333',
    embeds: [{ author: { name: 'New skill/characteristic' } }],
    ...extra,
  };
}

function firedMessage(id: string): TpFeedMessage {
  return advancementMessage(id, { embeds: [{ author: { name: 'Fired' } }] });
}

function advancement(
  overrides: Partial<TpFeedAdvancement> = {},
): TpFeedAdvancement {
  return {
    playerNumber: '6',
    playerName: 'Grimgor',
    position: 'Black Orc',
    teamName: 'Rocket From The Tombs',
    rosterLink: 'https://tourplay.net/en/blood-bowl/roster/1',
    selection: 'random',
    category: 'primary',
    gain: { skill: 'Wrestle' },
    sppCost: 3,
    valueText: 'Random Primary Wrestle ★3',
    rawValue: 'Random Primary ` Wrestle ` ` ★3 `',
    ...overrides,
  };
}

describe('TpFeedHistoryIndexService', () => {
  let service: TpFeedHistoryIndexService;
  let parser: MockProxy<TpFeedAdvancementParserService>;
  let feedParser: MockProxy<TpFeedParserService>;

  beforeEach(async () => {
    parser = mock<TpFeedAdvancementParserService>();
    feedParser = mock<TpFeedParserService>();
    // SnowflakeOrderService and TpFeedClassifierService are pure and
    // dependency-free, so they are passed real (CLAUDE.md's pure
    // decision-service carve-out).
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpFeedHistoryIndexService,
        SnowflakeOrderService,
        TpFeedClassifierService,
        { provide: TpFeedAdvancementParserService, useValue: parser },
        { provide: TpFeedParserService, useValue: feedParser },
      ],
    }).compile();
    service = moduleRef.get(TpFeedHistoryIndexService);
  });

  describe('isEvidence', () => {
    it('accepts a webhook message whose first embed is an advancement report', () => {
      expect(service.isEvidence(advancementMessage('1'))).toBe(true);
    });

    it('rejects a message not posted by a webhook', () => {
      expect(
        service.isEvidence(advancementMessage('1', { webhook_id: undefined })),
      ).toBe(false);
    });

    it('rejects a webhook message of another kind', () => {
      expect(
        service.isEvidence(
          advancementMessage('1', { embeds: [{ author: { name: 'Hired' } }] }),
        ),
      ).toBe(false);
    });

    it('rejects a webhook message without embeds', () => {
      expect(service.isEvidence(advancementMessage('1', { embeds: [] }))).toBe(
        false,
      );
    });

    it('rejects an advancement-author message whose title marks a kind the feed reads first', () => {
      expect(
        service.isEvidence(
          advancementMessage('1', {
            embeds: [
              {
                title: ':calendar: Match scheduled',
                author: { name: 'New skill/characteristic' },
              },
            ],
          }),
        ),
      ).toBe(false);
    });

    it('accepts a webhook message reporting a fired player', () => {
      expect(service.isEvidence(firedMessage('1'))).toBe(true);
    });

    it('rejects a temporary retirement, after which the player stays on the team', () => {
      expect(
        service.isEvidence(
          advancementMessage('1', {
            embeds: [{ author: { name: 'Temporarily retired' } }],
          }),
        ),
      ).toBe(false);
    });
  });

  describe('build', () => {
    it('lists fired players oldest first, apart from the reports', () => {
      const event = {
        kind: 'fired' as const,
        playerNumber: '10',
        playerName: 'Helmut Cool',
        position: 'Imperial Thrower',
        teamName: 'Bamberger Billy-Böbs',
        link: 'https://tourplay.net/en/blood-bowl/roster/167242',
      };
      feedParser.parse
        .mockReturnValueOnce({ status: 'event', event })
        .mockReturnValueOnce({
          status: 'event',
          event: { ...event, playerName: 'Ug' },
        });

      const index = service.build({
        messages: [firedMessage('10'), firedMessage('9')],
        guildId: GUILD,
        channelId: CHANNEL,
      });

      expect(feedParser.parse).toHaveBeenNthCalledWith(1, {
        id: '9',
        fromWebhook: true,
        embed: firedMessage('9').embeds[0],
      });
      expect(index.fired.map((row) => [row.messageId, row.playerName])).toEqual(
        [
          ['9', 'Helmut Cool'],
          ['10', 'Ug'],
        ],
      );
      expect(index.fired[0]).toEqual({
        messageId: '9',
        link: 'https://discord.com/channels/111/222/9',
        timestamp: new Date(TIMESTAMP),
        teamName: 'Bamberger Billy-Böbs',
        playerNumber: '10',
        playerName: 'Helmut Cool',
        position: 'Imperial Thrower',
        rosterLink: 'https://tourplay.net/en/blood-bowl/roster/167242',
      });
      expect(index.reports).toEqual({});
      expect(index.unparsed).toEqual([]);
      expect(parser.parse).not.toHaveBeenCalled();
    });

    it('lists a fired notification that did not parse as unparsed', () => {
      feedParser.parse.mockReturnValue({ status: 'unrecognized' });

      const index = service.build({
        messages: [firedMessage('5')],
        guildId: GUILD,
        channelId: CHANNEL,
      });

      expect(index).toEqual({
        reports: {},
        fired: [],
        unparsed: [
          {
            reason: 'fired notification did not match the expected shape',
            messageId: '5',
            link: 'https://discord.com/channels/111/222/5',
          },
        ],
      });
    });

    it('groups reports by team and player, oldest message first, whatever the input order', () => {
      parser.parse
        .mockReturnValueOnce({ ok: true, advancement: advancement() })
        .mockReturnValueOnce({
          ok: true,
          advancement: advancement({ gain: { skill: 'Block' }, sppCost: 6 }),
        });

      const index = service.build({
        messages: [advancementMessage('10'), advancementMessage('9')],
        guildId: GUILD,
        channelId: CHANNEL,
      });

      const reports = defined(
        index.reports['Rocket From The Tombs']?.['#6 Grimgor (Black Orc)'],
      );
      expect(reports.map((r) => r.messageId)).toEqual(['9', '10']);
      expect(parser.parse).toHaveBeenCalledWith(
        advancementMessage('9').embeds[0],
      );
      expect(reports[0]).toEqual({
        messageId: '9',
        link: 'https://discord.com/channels/111/222/9',
        teamName: 'Rocket From The Tombs',
        playerNumber: '6',
        playerName: 'Grimgor',
        position: 'Black Orc',
        timestamp: new Date(TIMESTAMP),
        botReacted: false,
        rosterLink: 'https://tourplay.net/en/blood-bowl/roster/1',
        selection: 'random',
        category: 'primary',
        gain: { skill: 'Wrestle' },
        sppCost: 3,
        valueText: 'Random Primary Wrestle ★3',
        rawValue: 'Random Primary ` Wrestle ` ` ★3 `',
      });
      expect(reports[1]?.gain).toEqual({ skill: 'Block' });
      expect(index.unparsed).toEqual([]);
    });

    it('keeps different teams and players apart', () => {
      parser.parse
        .mockReturnValueOnce({ ok: true, advancement: advancement() })
        .mockReturnValueOnce({
          ok: true,
          advancement: advancement({ teamName: 'Other Team' }),
        })
        .mockReturnValueOnce({
          ok: true,
          advancement: advancement({ playerNumber: '7', playerName: 'Ug' }),
        });

      const index = service.build({
        messages: ['1', '2', '3'].map((id) => advancementMessage(id)),
        guildId: GUILD,
        channelId: CHANNEL,
      });

      expect(Object.keys(index.reports)).toEqual([
        'Rocket From The Tombs',
        'Other Team',
      ]);
      expect(
        Object.keys(defined(index.reports['Rocket From The Tombs'])),
      ).toEqual(['#6 Grimgor (Black Orc)', '#7 Ug (Black Orc)']);
    });

    it('marks a report the bot reacted to with its check mark', () => {
      parser.parse.mockReturnValue({ ok: true, advancement: advancement() });

      const index = service.build({
        messages: [
          advancementMessage('1', {
            reactions: [{ me: true, emoji: { name: '✔️' } }],
          }),
          advancementMessage('2', {
            reactions: [{ me: false, emoji: { name: '✔️' } }],
          }),
          advancementMessage('3', {
            reactions: [{ me: true, emoji: { name: '👍' } }],
          }),
          advancementMessage('4', {
            reactions: [{ me: true, emoji: { name: null } }],
          }),
          advancementMessage('5'),
        ],
        guildId: GUILD,
        channelId: CHANNEL,
      });

      expect(
        defined(
          index.reports['Rocket From The Tombs']?.['#6 Grimgor (Black Orc)'],
        ).map((r) => r.botReacted),
      ).toEqual([true, false, false, false, false]);
    });

    it('skips messages that are not advancement reports without parsing them', () => {
      const index = service.build({
        messages: [advancementMessage('1', { webhook_id: undefined })],
        guildId: GUILD,
        channelId: CHANNEL,
      });

      expect(parser.parse).not.toHaveBeenCalled();
      expect(index).toEqual({ reports: {}, fired: [], unparsed: [] });
    });

    it('lists a report whose player line, team or link did not parse as unparsed', () => {
      parser.parse.mockReturnValue({ ok: false, failedField: 'player field' });

      const index = service.build({
        messages: [advancementMessage('5')],
        guildId: GUILD,
        channelId: CHANNEL,
      });

      expect(index).toEqual({
        reports: {},
        fired: [],
        unparsed: [
          {
            reason: 'player field did not match the expected shape',
            messageId: '5',
            link: 'https://discord.com/channels/111/222/5',
          },
        ],
      });
    });

    it('lists a report whose gain was not understood as unparsed', () => {
      parser.parse.mockReturnValue({
        ok: true,
        advancement: advancement({
          gain: undefined,
          valueText: 'Something new',
        }),
      });

      const index = service.build({
        messages: [advancementMessage('5')],
        guildId: GUILD,
        channelId: CHANNEL,
      });

      expect(index.reports).toEqual({});
      expect(index.unparsed).toEqual([
        {
          reason: 'advancement not understood: Something new',
          messageId: '5',
          link: 'https://discord.com/channels/111/222/5',
        },
      ]);
    });
  });
});

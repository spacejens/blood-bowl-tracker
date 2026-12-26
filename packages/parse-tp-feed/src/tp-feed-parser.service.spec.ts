import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TpFeedAdvancementParserService } from './tp-feed-advancement-parser.service';
import { TpFeedClassifierService } from './tp-feed-classifier.service';
import { TpFeedParserService } from './tp-feed-parser.service';
import {
  competitionTrophyMessage,
  firedMessage,
  hiredJourneymanMessage,
  hiredMessage,
  matchEndDrawMessage,
  matchEndWinMessage,
  matchEventMessage,
  matchScheduledMessage,
  matchStartMessage,
  newSkillMessage,
  nonWebhookMessage,
  registrationConfirmedMessage,
  sampleMessage,
  temporarilyRetiredMessage,
  unrecognizedMessage,
  uuidMatchStartMessage,
} from './tp-feed-samples.test-helpers';

describe('TpFeedParserService', () => {
  let service: TpFeedParserService;
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    warn = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    // The advancement parser and the classifier are pure and
    // dependency-free, so they are passed real (CLAUDE.md's pure
    // decision-service carve-out): these tests assert the whole event output
    // for real TP embed shapes.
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

  it('keeps the UUID match link of a start of match notification', () => {
    expect(service.parse(uuidMatchStartMessage())).toMatchObject({
      status: 'event',
      event: {
        kind: 'match-start',
        link: 'https://tourplay.net/en/blood-bowl/ogretoberfest-14/match/400a295c-6de6-4f14-bea8-422dfd85cf4e',
      },
    });
  });

  it('parses a start of match notification', () => {
    expect(service.parse(matchStartMessage())).toEqual({
      status: 'event',
      event: {
        kind: 'match-start',
        home: {
          name: 'EVERVAIN EGRETS',
          race: 'High Elf',
          coach: 'Patrick M',
        },
        away: {
          name: 'ROCKET FROM THE TOMBS',
          race: 'Tomb Kings',
          coach: 'Andreas Gunnarsson',
        },
        link: 'https://tourplay.net/en/blood-bowl/tloeg-blood-bowl-league-sasong-31/match/670570',
      },
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it('parses a drawn end of match notification', () => {
    expect(service.parse(matchEndDrawMessage())).toEqual({
      status: 'event',
      event: {
        kind: 'match-end',
        home: {
          name: 'EVERVAIN EGRETS',
          race: 'High Elf',
          coach: 'Patrick M',
        },
        away: {
          name: 'ROCKET FROM THE TOMBS',
          race: 'Tomb Kings',
          coach: 'Andreas Gunnarsson',
        },
        homeScore: 0,
        awayScore: 0,
        outcome: 'draw',
        winnerName: undefined,
        link: 'https://tourplay.net/en/blood-bowl/tloeg-blood-bowl-league-sasong-31/match/670570',
      },
    });
  });

  it('parses a won end of match notification, including the winner name', () => {
    expect(service.parse(matchEndWinMessage())).toEqual({
      status: 'event',
      event: {
        kind: 'match-end',
        home: {
          name: 'CALAVERA SELVÁTICA FC',
          race: 'Amazon',
          coach: 'MichaelF',
        },
        away: {
          name: "SATAN'S LITTLE HELPERS",
          race: 'Halfling',
          coach: 'Jens Rydholm',
        },
        homeScore: 2,
        awayScore: 1,
        outcome: 'win',
        winnerName: 'Calavera Selvática FC',
        link: 'https://tourplay.net/en/blood-bowl/tloeg-blood-bowl-league-sasong-31/match/670571',
      },
    });
  });

  it('parses a winner name that itself contains " in "', () => {
    const message = sampleMessage({
      title: ':checkered_flag:  End of the match',
      description: 'Winner Pain in Spain in 2 hours.',
      fields: [
        {
          name: '**PAIN IN SPAIN**\n`1290` High Elf\n:flag_se: Patrick M',
          value: '`      2      `',
          inline: true,
        },
        {
          name: '**ROCKET FROM THE TOMBS**\n`1650` Tomb Kings\n:flag_se: Andreas Gunnarsson',
          value: '`      1      `',
          inline: true,
        },
      ],
      url: 'https://tourplay.net/en/blood-bowl/match/1',
    });

    expect(service.parse(message)).toMatchObject({
      status: 'event',
      event: {
        outcome: 'win',
        winnerName: 'Pain in Spain',
      },
    });
  });

  it('parses a new skill/characteristic notification', () => {
    expect(service.parse(newSkillMessage())).toEqual({
      status: 'event',
      event: {
        kind: 'new-skill-or-characteristic',
        playerNumber: '8',
        playerName: 'Phothara The Crimson',
        position: 'Tomb Guardian',
        teamName: 'Rocket From The Tombs',
        description: 'Random Primary Guard ★8',
        link: 'https://tourplay.net/en/blood-bowl/roster/167242',
      },
    });
  });

  it('still returns a new skill/characteristic event, echoing the collapsed value text, when the wording is unknown', () => {
    expect(
      service.parse(
        sampleMessage({
          author: {
            name: 'New skill/characteristic',
            url: 'https://tourplay.net/en/blood-bowl/roster/167242',
          },
          fields: [
            {
              name: '`#8` Phothara The Crimson *(Tomb Guardian)*',
              value: 'Something ` new `  ` ★8 `',
              inline: false,
            },
          ],
          footer: { text: 'Rocket From The Tombs' },
        }),
      ),
    ).toMatchObject({
      status: 'event',
      event: {
        kind: 'new-skill-or-characteristic',
        description: 'Something new ★8',
      },
    });
  });

  it('parses a hired notification', () => {
    expect(service.parse(hiredMessage())).toEqual({
      status: 'event',
      event: {
        kind: 'hired',
        playerNumber: '3',
        playerName: 'Ragnfred Brownlock',
        position: 'Halfling Hefty',
        teamName: "Satan's Little Helpers",
        link: 'https://tourplay.net/en/blood-bowl/roster/167242',
      },
    });
  });

  it('parses a hired journeyman notification as a hire', () => {
    expect(service.parse(hiredJourneymanMessage())).toEqual({
      status: 'event',
      event: {
        kind: 'hired',
        playerNumber: '12',
        playerName: 'Gunther Stahl',
        position: 'Lineman',
        teamName: "Satan's Little Helpers",
        link: 'https://tourplay.net/en/blood-bowl/roster/167242',
      },
    });
  });

  it('parses a fired notification', () => {
    expect(service.parse(firedMessage())).toEqual({
      status: 'event',
      event: {
        kind: 'fired',
        playerNumber: '10',
        playerName: 'Helmut Cool',
        position: 'Imperial Thrower',
        teamName: 'Bamberger Billy-Böbs',
        link: 'https://tourplay.net/en/blood-bowl/roster/167242',
      },
    });
  });

  it('parses a temporarily retired notification', () => {
    expect(service.parse(temporarilyRetiredMessage())).toEqual({
      status: 'event',
      event: {
        kind: 'temporarily-retired',
        playerNumber: '8',
        playerName: 'Drekavac the Undying',
        position: 'Halfling Hopeful',
        teamName: "Satan's Little Helpers",
        link: 'https://tourplay.net/en/blood-bowl/roster/179572',
      },
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it('parses a match scheduled notification, keeping its time as displayed', () => {
    expect(service.parse(matchScheduledMessage())).toEqual({
      status: 'event',
      event: {
        kind: 'match-scheduled',
        home: {
          name: 'EXAMPLE EAGLES',
          race: 'Human',
          coach: 'Example Coach',
        },
        away: {
          name: 'SAMPLE SKAVEN',
          race: 'Skaven',
          coach: 'Sample Coach',
        },
        scheduledText: 'Monday, November 23, 2026 · 5:00:00 PM (UTC +1)',
        link: 'https://tourplay.net/en/blood-bowl/example-league-season-31/match/0123456789abcdef0123456789abcdef',
      },
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([undefined, null, ''])(
    'parses a match scheduled notification whose description is %j, without a time',
    (description) => {
      const message = matchScheduledMessage();
      const { description: _description, ...embed } = { ...message.embed };

      const result = service.parse({
        ...message,
        embed: {
          ...embed,
          ...(description !== undefined && { description }),
        },
      });

      expect(result).toMatchObject({
        status: 'event',
        event: { kind: 'match-scheduled' },
      });
      expect(result).not.toHaveProperty('event.scheduledText');
    },
  );

  it('ignores a registration confirmed notification without warning', () => {
    expect(service.parse(registrationConfirmedMessage())).toEqual({
      status: 'ignored',
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it('ignores an in-match event notification without warning', () => {
    expect(service.parse(matchEventMessage())).toEqual({
      status: 'ignored',
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it('reports a non-webhook message as not a notification, without warning', () => {
    expect(service.parse(nonWebhookMessage())).toEqual({
      status: 'not-a-notification',
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it('reports a webhook message with no embeds as not a notification, without warning', () => {
    const message = { id: 'x', fromWebhook: true, embed: undefined };
    expect(service.parse(message)).toEqual({ status: 'not-a-notification' });
    expect(warn).not.toHaveBeenCalled();
  });

  it('warns with a diagnosable excerpt for an unrecognized shape', () => {
    expect(service.parse(unrecognizedMessage())).toEqual({
      status: 'unrecognized',
    });
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('Unrecognized TP notification'),
    );
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(':tada:  League promotion'),
    );
  });

  it('parses a competition trophy announcement', () => {
    expect(service.parse(competitionTrophyMessage())).toEqual({
      status: 'event',
      event: {
        kind: 'competition-trophy',
        link: 'https://tourplay.net/en/blood-bowl/tloegbbl-sasong-30/awards',
      },
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it('parses a trophy announcement whatever trophy its title names', () => {
    const result = service.parse(
      sampleMessage({
        title: ':trophy:  Award Best Stunty Team!',
        url: 'https://tourplay.net/en/blood-bowl/tloegbbl-sasong-30/awards',
      }),
    );

    expect(result).toEqual({
      status: 'event',
      event: {
        kind: 'competition-trophy',
        link: 'https://tourplay.net/en/blood-bowl/tloegbbl-sasong-30/awards',
      },
    });
  });
});

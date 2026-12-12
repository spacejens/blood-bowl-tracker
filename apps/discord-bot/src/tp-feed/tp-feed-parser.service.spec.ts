import { TpFeedAdvancementParserService } from '@blood-bowl-tracker/parse-tp-feed';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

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
    // TpFeedAdvancementParserService is pure and dependency-free, so it is
    // passed real (CLAUDE.md's pure decision-service carve-out): these tests
    // assert the bot's whole event output for real TP embed shapes.
    const moduleRef = await Test.createTestingModule({
      providers: [TpFeedParserService, TpFeedAdvancementParserService],
    }).compile();
    service = moduleRef.get(TpFeedParserService);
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
        winnerName: null,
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

  it('ignores a match scheduled notification without warning', () => {
    expect(service.parse(matchScheduledMessage())).toEqual({
      status: 'ignored',
    });
    expect(warn).not.toHaveBeenCalled();
  });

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
    const message = { id: 'x', webhookId: 'w', embeds: [] } as never;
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

  it('warns and reports unrecognized when a team field is malformed', () => {
    const message = sampleMessage({
      title: ':football:  1 min - Start of match',
      fields: [
        { name: '**ONLY ONE LINE**', value: '`      0      `', inline: true },
        {
          name: '**ROCKET FROM THE TOMBS**\n`1575` Tomb Kings\n:flag_se: Andreas Gunnarsson',
          value: '`      0      `',
          inline: true,
        },
      ],
      url: 'https://tourplay.net/en/blood-bowl/match/1',
    });

    expect(service.parse(message)).toEqual({ status: 'unrecognized' });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('match-start'));
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('home team field'),
    );
  });

  it('warns and reports unrecognized when the away team field is missing', () => {
    const message = sampleMessage({
      title: ':football:  1 min - Start of match',
      fields: [
        {
          name: '**EVERVAIN EGRETS**\n`1400` High Elf\n:flag_se: Patrick M',
          value: '`      0      `',
          inline: true,
        },
      ],
      url: 'https://tourplay.net/en/blood-bowl/match/1',
    });

    expect(service.parse(message)).toEqual({ status: 'unrecognized' });
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('away team field'),
    );
  });

  it('warns and reports unrecognized when a start of match has no link', () => {
    const message = sampleMessage({
      title: ':football:  1 min - Start of match',
      fields: [
        {
          name: '**EVERVAIN EGRETS**\n`1400` High Elf\n:flag_se: Patrick M',
          value: '`      0      `',
          inline: true,
        },
        {
          name: '**ROCKET FROM THE TOMBS**\n`1575` Tomb Kings\n:flag_se: Andreas Gunnarsson',
          value: '`      0      `',
          inline: true,
        },
      ],
    });

    expect(service.parse(message)).toEqual({ status: 'unrecognized' });
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('url did not match the expected shape'),
    );
  });

  it('warns and reports unrecognized when a score is not a number', () => {
    const message = sampleMessage({
      title: ':checkered_flag:  End of the match',
      description: 'Draw in 1 hour.',
      fields: [
        {
          name: '**EVERVAIN EGRETS**\n`1290` High Elf\n:flag_se: Patrick M',
          value: '`      -      `',
          inline: true,
        },
        {
          name: '**ROCKET FROM THE TOMBS**\n`1650` Tomb Kings\n:flag_se: Andreas Gunnarsson',
          value: '`      0      `',
          inline: true,
        },
      ],
      url: 'https://tourplay.net/en/blood-bowl/match/1',
    });

    expect(service.parse(message)).toEqual({ status: 'unrecognized' });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('home score'));
  });

  it('warns and reports unrecognized when the away score is not a number', () => {
    const message = sampleMessage({
      title: ':checkered_flag:  End of the match',
      description: 'Draw in 1 hour.',
      fields: [
        {
          name: '**EVERVAIN EGRETS**\n`1290` High Elf\n:flag_se: Patrick M',
          value: '`      0      `',
          inline: true,
        },
        {
          name: '**ROCKET FROM THE TOMBS**\n`1650` Tomb Kings\n:flag_se: Andreas Gunnarsson',
          value: '`      x      `',
          inline: true,
        },
      ],
      url: 'https://tourplay.net/en/blood-bowl/match/1',
    });

    expect(service.parse(message)).toEqual({ status: 'unrecognized' });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('away score'));
  });

  it('warns and reports unrecognized when an end of match outcome is unreadable', () => {
    const message = sampleMessage({
      title: ':checkered_flag:  End of the match',
      description: 'Abandoned after 10 minutes.',
      fields: [
        {
          name: '**EVERVAIN EGRETS**\n`1290` High Elf\n:flag_se: Patrick M',
          value: '`      0      `',
          inline: true,
        },
        {
          name: '**ROCKET FROM THE TOMBS**\n`1650` Tomb Kings\n:flag_se: Andreas Gunnarsson',
          value: '`      0      `',
          inline: true,
        },
      ],
      url: 'https://tourplay.net/en/blood-bowl/match/1',
    });

    expect(service.parse(message)).toEqual({ status: 'unrecognized' });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('description'));
  });

  it('warns and reports unrecognized when a player field does not match', () => {
    const message = sampleMessage({
      author: {
        name: 'Hired',
        url: 'https://tourplay.net/en/blood-bowl/roster/1',
      },
      fields: [{ name: 'Ragnfred Brownlock', value: '', inline: false }],
      footer: { text: 'Some Team' },
    });

    expect(service.parse(message)).toEqual({ status: 'unrecognized' });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('player field'));
  });

  it('warns and reports unrecognized when the team footer is missing', () => {
    const message = sampleMessage({
      author: {
        name: 'Fired',
        url: 'https://tourplay.net/en/blood-bowl/roster/1',
      },
      fields: [
        {
          name: '`#10` Helmut Cool *(Imperial Thrower)*',
          value: '',
          inline: false,
        },
      ],
    });

    expect(service.parse(message)).toEqual({ status: 'unrecognized' });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('footer.text'));
  });

  it('warns and reports unrecognized when a hire notification has no link', () => {
    const message = sampleMessage({
      author: { name: 'Hired' },
      fields: [
        {
          name: '`#3` Ragnfred Brownlock *(Halfling Hefty)*',
          value: '',
          inline: false,
        },
      ],
      footer: { text: 'Some Team' },
    });

    expect(service.parse(message)).toEqual({ status: 'unrecognized' });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('author.url'));
  });

  describe('a temporarily retired notification that does not parse', () => {
    const playerField = {
      name: '`#8` Drekavac the Undying *(Halfling Hopeful)*',
      value: '',
      inline: false,
    };
    const rosterUrl = 'https://tourplay.net/en/blood-bowl/roster/179572';

    it('reports unrecognized when the player field does not match', () => {
      const message = sampleMessage({
        author: { name: 'Temporarily retired', url: rosterUrl },
        fields: [{ name: 'Drekavac the Undying', value: '', inline: false }],
        footer: { text: "Satan's Little Helpers" },
      });

      expect(service.parse(message)).toEqual({ status: 'unrecognized' });
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('temporarily-retired'),
      );
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('player field'),
      );
    });

    it('reports unrecognized when the team footer is missing', () => {
      const message = sampleMessage({
        author: { name: 'Temporarily retired', url: rosterUrl },
        fields: [playerField],
      });

      expect(service.parse(message)).toEqual({ status: 'unrecognized' });
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('footer.text'));
    });

    it('reports unrecognized when there is no roster link', () => {
      const message = sampleMessage({
        author: { name: 'Temporarily retired' },
        fields: [playerField],
        footer: { text: "Satan's Little Helpers" },
      });

      expect(service.parse(message)).toEqual({ status: 'unrecognized' });
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('author.url'));
    });
  });

  it('warns and reports unrecognized when a skill description is only backticks and whitespace', () => {
    const message = sampleMessage({
      author: {
        name: 'New skill/characteristic',
        url: 'https://tourplay.net/en/blood-bowl/roster/1',
      },
      fields: [
        {
          name: '`#8` Phothara The Crimson *(Tomb Guardian)*',
          value: '  ` `  ',
          inline: false,
        },
      ],
      footer: { text: 'Some Team' },
    });

    expect(service.parse(message)).toEqual({ status: 'unrecognized' });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('field value'));
  });

  it('warns and reports unrecognized when an end of match has a malformed home team field', () => {
    const message = sampleMessage({
      title: ':checkered_flag:  End of the match',
      description: 'Draw in 1 hour.',
      fields: [
        { name: '**ONLY ONE LINE**', value: '`      0      `', inline: true },
        {
          name: '**ROCKET FROM THE TOMBS**\n`1575` Tomb Kings\n:flag_se: Andreas Gunnarsson',
          value: '`      0      `',
          inline: true,
        },
      ],
      url: 'https://tourplay.net/en/blood-bowl/match/1',
    });

    expect(service.parse(message)).toEqual({ status: 'unrecognized' });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('match-end'));
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('home team field'),
    );
  });

  it('warns and reports unrecognized when an end of match has a malformed away team field', () => {
    const message = sampleMessage({
      title: ':checkered_flag:  End of the match',
      description: 'Draw in 1 hour.',
      fields: [
        {
          name: '**EVERVAIN EGRETS**\n`1290` High Elf\n:flag_se: Patrick M',
          value: '`      0      `',
          inline: true,
        },
        { name: '**MISSING LINES**', value: '`      0      `', inline: true },
      ],
      url: 'https://tourplay.net/en/blood-bowl/match/1',
    });

    expect(service.parse(message)).toEqual({ status: 'unrecognized' });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('match-end'));
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('away team field'),
    );
  });

  it('warns and reports unrecognized when an end of match has no link', () => {
    const message = sampleMessage({
      title: ':checkered_flag:  End of the match',
      description: 'Draw in 1 hour.',
      fields: [
        {
          name: '**EVERVAIN EGRETS**\n`1290` High Elf\n:flag_se: Patrick M',
          value: '`      0      `',
          inline: true,
        },
        {
          name: '**ROCKET FROM THE TOMBS**\n`1650` Tomb Kings\n:flag_se: Andreas Gunnarsson',
          value: '`      0      `',
          inline: true,
        },
      ],
    });

    expect(service.parse(message)).toEqual({ status: 'unrecognized' });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('match-end'));
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('url did not match the expected shape'),
    );
  });

  it('warns and reports unrecognized when a skill notification has a malformed player field', () => {
    const message = sampleMessage({
      author: {
        name: 'New skill/characteristic',
        url: 'https://tourplay.net/en/blood-bowl/roster/1',
      },
      fields: [
        {
          name: 'Phothara The Crimson',
          value: 'Random Primary Guard',
          inline: false,
        },
      ],
      footer: { text: 'Some Team' },
    });

    expect(service.parse(message)).toEqual({ status: 'unrecognized' });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('new-skill'));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('player field'));
  });

  it('warns and reports unrecognized when a skill notification has no team footer', () => {
    const message = sampleMessage({
      author: {
        name: 'New skill/characteristic',
        url: 'https://tourplay.net/en/blood-bowl/roster/1',
      },
      fields: [
        {
          name: '`#8` Phothara The Crimson *(Tomb Guardian)*',
          value: 'Random Primary Guard',
          inline: false,
        },
      ],
    });

    expect(service.parse(message)).toEqual({ status: 'unrecognized' });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('new-skill'));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('footer.text'));
  });

  it('warns and reports unrecognized when a skill notification has no link', () => {
    const message = sampleMessage({
      author: { name: 'New skill/characteristic' },
      fields: [
        {
          name: '`#8` Phothara The Crimson *(Tomb Guardian)*',
          value: 'Random Primary Guard',
          inline: false,
        },
      ],
      footer: { text: 'Some Team' },
    });

    expect(service.parse(message)).toEqual({ status: 'unrecognized' });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('new-skill'));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('author.url'));
  });

  it('warns and reports unrecognized when a team field has an empty race line', () => {
    const message = sampleMessage({
      title: ':football:  1 min - Start of match',
      fields: [
        {
          name: '**EVERVAIN EGRETS**\n`1400` \n:flag_se: Patrick M',
          value: '`      0      `',
          inline: true,
        },
        {
          name: '**ROCKET FROM THE TOMBS**\n`1575` Tomb Kings\n:flag_se: Andreas Gunnarsson',
          value: '`      0      `',
          inline: true,
        },
      ],
      url: 'https://tourplay.net/en/blood-bowl/match/1',
    });

    expect(service.parse(message)).toEqual({ status: 'unrecognized' });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('match-start'));
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('home team field'),
    );
  });

  it('warns and reports unrecognized when a team field has an empty coach line', () => {
    const message = sampleMessage({
      title: ':football:  1 min - Start of match',
      fields: [
        {
          name: '**EVERVAIN EGRETS**\n`1400` High Elf\n:flag_se: ',
          value: '`      0      `',
          inline: true,
        },
        {
          name: '**ROCKET FROM THE TOMBS**\n`1575` Tomb Kings\n:flag_se: Andreas Gunnarsson',
          value: '`      0      `',
          inline: true,
        },
      ],
      url: 'https://tourplay.net/en/blood-bowl/match/1',
    });

    expect(service.parse(message)).toEqual({ status: 'unrecognized' });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('match-start'));
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('home team field'),
    );
  });

  it('includes "(none)" placeholders in describe() for undefined fields', () => {
    const message = sampleMessage({
      fields: [],
      author: {},
    });

    expect(service.parse(message)).toEqual({ status: 'unrecognized' });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('title=(none)'));
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('author.name=(none)'),
    );
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('description=(none)'),
    );
  });

  it('uses default empty string when match end description is undefined', () => {
    const message = sampleMessage({
      title: ':checkered_flag:  End of the match',
      fields: [
        {
          name: '**EVERVAIN EGRETS**\n`1290` High Elf\n:flag_se: Patrick M',
          value: '`      0      `',
          inline: true,
        },
        {
          name: '**ROCKET FROM THE TOMBS**\n`1650` Tomb Kings\n:flag_se: Andreas Gunnarsson',
          value: '`      0      `',
          inline: true,
        },
      ],
      url: 'https://tourplay.net/en/blood-bowl/match/1',
    });

    expect(service.parse(message)).toEqual({ status: 'unrecognized' });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('description'));
  });

  it('reports unrecognized when player field is missing entirely', () => {
    const message = sampleMessage({
      author: {
        name: 'New skill/characteristic',
        url: 'https://tourplay.net/en/blood-bowl/roster/1',
      },
      fields: [],
      footer: { text: 'Some Team' },
    });

    expect(service.parse(message)).toEqual({ status: 'unrecognized' });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('player field'));
  });

  it('warns and reports unrecognized when a skill notification field value is missing entirely (no value key)', () => {
    const message = sampleMessage({
      author: {
        name: 'New skill/characteristic',
        url: 'https://tourplay.net/en/blood-bowl/roster/1',
      },
      fields: [
        {
          name: '`#8` Phothara The Crimson *(Tomb Guardian)*',
          inline: false,
        } as never,
      ],
      footer: { text: 'Some Team' },
    });

    expect(service.parse(message)).toEqual({ status: 'unrecognized' });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('field value'));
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

  it('warns and reports unrecognized when a trophy announcement has no link', () => {
    const result = service.parse(
      sampleMessage({ title: ':trophy:  Award Overall Champion!' }),
    );

    expect(result).toEqual({ status: 'unrecognized' });
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('competition-trophy'),
    );
  });

  it('warns and reports unrecognized when a trophy announcement has an empty link', () => {
    const result = service.parse(
      sampleMessage({ title: ':trophy:  Award Overall Champion!', url: '' }),
    );

    expect(result).toEqual({ status: 'unrecognized' });
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('competition-trophy'),
    );
  });

  it.each([
    ['without the trophy icon', 'Award Overall Champion!'],
    ['with the trophy icon but no award', ':trophy:  Season standings'],
  ])('reports a title %s as unrecognized', (_name, title) => {
    const result = service.parse(
      sampleMessage({
        title,
        url: 'https://tourplay.net/en/blood-bowl/tloegbbl-sasong-30/awards',
      }),
    );

    expect(result).toEqual({ status: 'unrecognized' });
  });

  describe('title, description and field boundaries', () => {
    const LINK = 'https://tourplay.net/en/blood-bowl/match/1';
    const teamField = (lines: { name?: string; coach?: string }) => ({
      name: `${lines.name ?? '**EVERVAIN EGRETS**'}\n\`1290\` High Elf\n${lines.coach ?? ':flag_se: Patrick M'}`,
      value: '`      0      `',
      inline: true,
    });
    const awayField = {
      name: '**ROCKET FROM THE TOMBS**\n`1650` Tomb Kings\n:flag_se: Andreas Gunnarsson',
      value: '`      0      `',
      inline: true,
    };
    const endMessage = (options: {
      description?: string;
      homeValue?: string;
      awayValue?: string;
    }) =>
      sampleMessage({
        title: ':checkered_flag:  End of the match',
        description: options.description ?? 'Draw in 1 hour.',
        fields: [
          { ...teamField({}), value: options.homeValue ?? '`      0      `' },
          { ...awayField, value: options.awayValue ?? '`      0      `' },
        ],
        url: LINK,
      });

    it.each([
      ['an icon without the start text', ':football:  Kick-off'],
      ['start text without the icon', '1 min - Start of match'],
      ['an end icon without the end text', ':checkered_flag:  Full time'],
      ['end text without the icon', 'End of the match'],
    ])('reports a title with %s as unrecognized', (_name, title) => {
      const result = service.parse(
        sampleMessage({
          title,
          description: 'Draw in 1 hour.',
          fields: [teamField({}), awayField],
          url: LINK,
        }),
      );

      expect(result).toEqual({ status: 'unrecognized' });
    });

    it('reports an unrecognized shape with the excerpt parts separated by spaces', () => {
      service.parse(
        sampleMessage({
          title: ':tada:  League promotion',
          description: 'Promoted',
          author: { name: 'League' },
        }),
      );

      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining(
          'title=:tada:  League promotion author.name=League description=Promoted',
        ),
      );
    });

    it('names the url as the failed field when a trophy announcement has no link', () => {
      service.parse(
        sampleMessage({ title: ':trophy:  Award Overall Champion!' }),
      );

      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('url did not match the expected shape'),
      );
    });

    it.each([
      ['a prefix before Winner', 'Not Winner Team A in 2 hours.'],
      ['a prefix before Draw', 'Big Draw in 2 hours.'],
      [
        'a second line after the winner sentence',
        'Winner Team A in 2 hours.\nMore',
      ],
      ['a second line after the draw sentence', 'Draw in 2 hours.\nMore'],
      ['a Draw not followed by whitespace-separated in', 'Draw  of 2 hours.'],
    ])(
      'reports an end of match description with %s as unrecognized',
      (_name, description) => {
        expect(service.parse(endMessage({ description }))).toEqual({
          status: 'unrecognized',
        });
      },
    );

    it('reads a winner name after several spaces following Winner', () => {
      expect(
        service.parse(
          endMessage({ description: 'Winner  Team A in 2 hours.' }),
        ),
      ).toMatchObject({ event: { outcome: 'win', winnerName: 'Team A' } });
    });

    it('reads a draw whose words are separated by several spaces', () => {
      expect(
        service.parse(endMessage({ description: 'Draw  in  2 hours.' })),
      ).toMatchObject({ event: { outcome: 'draw' } });
    });

    it('reads a multi-digit score', () => {
      expect(
        service.parse(endMessage({ homeValue: '`     12     `' })),
      ).toMatchObject({ event: { homeScore: 12, awayScore: 0 } });
    });

    it.each([
      ['trailing text', '`     1x     `'],
      ['leading text', '`     x1     `'],
    ])('reports a score with %s as unrecognized', (_name, homeValue) => {
      expect(service.parse(endMessage({ homeValue }))).toEqual({
        status: 'unrecognized',
      });
    });

    it('trims whitespace around a bolded team name', () => {
      const result = service.parse(
        sampleMessage({
          title: ':football:  1 min - Start of match',
          fields: [teamField({ name: '** EVERVAIN EGRETS **' }), awayField],
          url: LINK,
        }),
      );

      expect(result).toMatchObject({
        event: { home: { name: 'EVERVAIN EGRETS' } },
      });
    });

    it('removes only a leading flag shortcode from the coach line', () => {
      const result = service.parse(
        sampleMessage({
          title: ':football:  1 min - Start of match',
          fields: [teamField({ coach: 'Patrick :tada: M' }), awayField],
          url: LINK,
        }),
      );

      expect(result).toMatchObject({
        event: { home: { coach: 'Patrick :tada: M' } },
      });
    });
  });
});

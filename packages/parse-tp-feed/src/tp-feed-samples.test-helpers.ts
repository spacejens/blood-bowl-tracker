import type { TpFeedMessageInput } from './tp-feed-message-input';

/**
 * The subset of a Discord embed the TP feed parser reads. Deliberately a
 * hand-written shape rather than discord.js's `Embed` class: these fixtures
 * are transcribed from raw captured API payloads, and constructing real
 * discord.js `Embed` instances would add nothing the parser can tell apart.
 */
export interface SampleEmbed {
  title?: string;
  description?: string;
  url?: string;
  fields?: { name: string; value: string; inline: boolean }[];
  author?: { name?: string; url?: string };
  footer?: { text: string };
}

const SAMPLE_MESSAGE_ID = '1400000000000000001';

/** A webhook-posted message carrying one embed — the TP notification shape. */
export function sampleMessage(embed: SampleEmbed): TpFeedMessageInput {
  return {
    id: SAMPLE_MESSAGE_ID,
    fromWebhook: true,
    embed: { fields: [], ...embed },
  };
}

export function matchStartMessage(): TpFeedMessageInput {
  return sampleMessage({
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
    url: 'https://tourplay.net/en/blood-bowl/tloeg-blood-bowl-league-sasong-31/match/670570',
  });
}

export function uuidMatchStartMessage(): TpFeedMessageInput {
  return sampleMessage({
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
    url: 'https://tourplay.net/en/blood-bowl/ogretoberfest-14/match/400a295c-6de6-4f14-bea8-422dfd85cf4e',
  });
}

export function matchEndDrawMessage(): TpFeedMessageInput {
  return sampleMessage({
    title: ':checkered_flag:  End of the match',
    description: 'Draw in 2 hours and 46 minutes.',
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
      {
        name: 'Total winnings',
        value: '` +70,000 ` ` +70,000 `',
        inline: false,
      },
      { name: 'Dedicated fans', value: '` +0 ` ` +0 `', inline: false },
    ],
    url: 'https://tourplay.net/en/blood-bowl/tloeg-blood-bowl-league-sasong-31/match/670570',
  });
}

export function matchEndWinMessage(): TpFeedMessageInput {
  return sampleMessage({
    title: ':checkered_flag:  End of the match',
    description: 'Winner Calavera Selvática FC in 3 hours and 30 minutes.',
    fields: [
      {
        name: '**CALAVERA SELVÁTICA FC**\n`1010` Amazon\n:flag_se: MichaelF',
        value: '`      2      `',
        inline: true,
      },
      {
        name: "**SATAN'S LITTLE HELPERS**\n`1120` Halfling\n:flag_se: Jens Rydholm",
        value: '`      1      `',
        inline: true,
      },
      {
        name: 'Total winnings',
        value: '` +65,000 ` ` +55,000 `',
        inline: false,
      },
      { name: 'Dedicated fans', value: '` +0 ` ` +0 `', inline: false },
    ],
    url: 'https://tourplay.net/en/blood-bowl/tloeg-blood-bowl-league-sasong-31/match/670571',
  });
}

export function newSkillMessage(): TpFeedMessageInput {
  return sampleMessage({
    author: {
      name: 'New skill/characteristic',
      url: 'https://tourplay.net/en/blood-bowl/roster/167242',
    },
    fields: [
      {
        name: '`#8` Phothara The Crimson *(Tomb Guardian)*',
        value: 'Random Primary ` Guard ` ` ★8 `',
        inline: false,
      },
    ],
    footer: { text: 'Rocket From The Tombs' },
  });
}

export function hiredMessage(): TpFeedMessageInput {
  return sampleMessage({
    author: {
      name: 'Hired',
      url: 'https://tourplay.net/en/blood-bowl/roster/167242',
    },
    fields: [
      {
        name: '`#3` Ragnfred Brownlock *(Halfling Hefty)*',
        value: '',
        inline: false,
      },
    ],
    footer: { text: "Satan's Little Helpers" },
  });
}

/** The same shape as Hired, for a player created during a match and then kept. */
export function hiredJourneymanMessage(): TpFeedMessageInput {
  return sampleMessage({
    author: {
      name: 'Hired Journeyman',
      url: 'https://tourplay.net/en/blood-bowl/roster/167242',
    },
    fields: [
      {
        name: '`#12` Gunther Stahl *(Lineman)*',
        value: '',
        inline: false,
      },
    ],
    footer: { text: "Satan's Little Helpers" },
  });
}

export function firedMessage(): TpFeedMessageInput {
  return sampleMessage({
    author: {
      name: 'Fired',
      url: 'https://tourplay.net/en/blood-bowl/roster/167242',
    },
    fields: [
      {
        name: '`#10` Helmut Cool *(Imperial Thrower)*',
        value: '',
        inline: false,
      },
    ],
    footer: { text: 'Bamberger Billy-Böbs' },
  });
}

/** Transcribed from a real TP payload; the same shape as Hired/Fired. */
export function temporarilyRetiredMessage(): TpFeedMessageInput {
  return sampleMessage({
    author: {
      name: 'Temporarily retired',
      url: 'https://tourplay.net/en/blood-bowl/roster/179572',
    },
    fields: [
      {
        name: '`#8` Drekavac the Undying *(Halfling Hopeful)*',
        value: '',
        inline: false,
      },
    ],
    footer: { text: "Satan's Little Helpers" },
  });
}

/**
 * A competition trophy announcement. The title's text after "Award" names
 * the trophy; the author is the competition, the url its awards page, the
 * description the winner and the fields the runner-up and consolation.
 */
export function competitionTrophyMessage(): TpFeedMessageInput {
  return sampleMessage({
    title: ':trophy:  Award Overall Champion!',
    author: { name: 'tLoEGBBL Säsong 30' },
    url: 'https://tourplay.net/en/blood-bowl/tloegbbl-sasong-30/awards',
    description: '**CALAVERA SELVÁTICA FC**\n:flag_se: MichaelF',
    fields: [
      {
        name: 'Runner-up',
        value: "**SATAN'S LITTLE HELPERS**\n:flag_se: Jens Rydholm",
        inline: true,
      },
      {
        name: 'Consolation',
        value: '**EVERVAIN EGRETS**\n:flag_se: Patrick M',
        inline: true,
      },
    ],
  });
}

/**
 * A scheduled match. The description is the scheduled time as TP displays
 * it, the url the match page, the author the competition and the footer the
 * stage and matchday.
 */
export function matchScheduledMessage(): TpFeedMessageInput {
  return sampleMessage({
    title: ':calendar_spiral:  Match scheduled',
    description: 'Monday, November 23, 2026 · 5:00:00 PM (UTC +1)',
    fields: [
      {
        name: '**EXAMPLE EAGLES**\n`1160` Human\n:flag_se: Example Coach',
        value: ':white_check_mark:',
        inline: true,
      },
      {
        name: '**SAMPLE SKAVEN**\n`1090` Skaven\n:flag_se: Sample Coach',
        value: ':white_check_mark:',
        inline: true,
      },
    ],
    url: 'https://tourplay.net/en/blood-bowl/example-league-season-31/match/0123456789abcdef0123456789abcdef',
    author: { name: 'Example League Season 31' },
    footer: { text: 'Season | Main ·  · Matchday 11' },
  });
}

/** The generic in-match event embed — recognised and ignored by the parser. */
export function matchEventMessage(): TpFeedMessageInput {
  return sampleMessage({
    author: {
      name: 'Match Event',
      url: 'https://tourplay.net/en/blood-bowl/tloeg-blood-bowl-league-sasong-31/match/670570',
    },
    fields: [
      { name: '`#8` Phothara The Crimson', value: 'Touchdown', inline: false },
    ],
  });
}

/** A TP-shaped message of no known kind, to exercise the drift warning. */
export function unrecognizedMessage(): TpFeedMessageInput {
  return sampleMessage({
    title: ':tada:  League promotion',
    description: 'Something TP started posting that we have never seen.',
    fields: [],
    author: { name: 'League' },
  });
}

/** An ordinary human message in the source channel: not a candidate at all. */
export function nonWebhookMessage(): TpFeedMessageInput {
  return { id: SAMPLE_MESSAGE_ID, fromWebhook: false, embed: undefined };
}

/**
 * Recognised and ignored by the parser: a coach registering for a
 * competition. It names no team, roster or match.
 */
export function registrationConfirmedMessage(): TpFeedMessageInput {
  return sampleMessage({
    title: ':tickets: Registration confirmed',
    description: ':flag_se: **Example Organiser**',
    url: 'https://tourplay.net/en/blood-bowl/tloeg-blood-bowl-league-sasong-32/players',
    author: { name: 'tLoEG Blood Bowl League Säsong 32' },
  });
}

/**
 * A competition news post. The title after the loudspeaker is the post's
 * headline; the author is the competition, the url its news page, the
 * footer the poster and the description the post's free text.
 */
export function competitionNewsMessage(): TpFeedMessageInput {
  return sampleMessage({
    title: ':loudspeaker:  Spelschema Säsong 31',
    author: { name: 'tLoEG Blood Bowl League Säsong 31' },
    url: 'https://tourplay.net/en/blood-bowl/tloeg-blood-bowl-league-sasong-31/news',
    description: 'Period 1: v28-29\r\nPeriod 2: v30-31\r\nSlutspel: 5/12',
    footer: { text: 'Example Organiser' },
  });
}

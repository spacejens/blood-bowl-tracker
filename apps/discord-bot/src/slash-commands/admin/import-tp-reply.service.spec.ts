import type {
  ImportResult,
  TpOfficialTeamsImportResult,
} from '@blood-bowl-tracker/api-contract';
import type { TpFetchTeamImportResult } from '@blood-bowl-tracker/import-tp-server';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { MessageFlags } from 'discord.js';
import { beforeEach, describe, expect, it } from 'vitest';

import { MAX_DESCRIPTION_LENGTH } from '../../description-limits';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import { ErrorListFitService } from '../../tp-import/error-list-fit.service';
import type { TpImportOutcome } from '../../tp-import/tp-import-dispatch.service';
import { TpImportFailureService } from '../../tp-import/tp-import-failure.service';
import { ImportTpReplyService } from './import-tp-reply.service';

const imported = (count: number): ImportResult => ({
  success: true,
  imported: count,
  errors: [],
});
const failedWith = (message: string): ImportResult => ({
  success: false,
  imported: 0,
  errors: [{ item: 1, message }],
});
const team = (players: number): TpFetchTeamImportResult => ({
  team: imported(1),
  players: imported(players),
  era: 'Fourth era',
  teamEra: { id: 31, eraId: 40 },
  sppPlayers: [],
});

/** The reply's single embed. */
function embed(reply: unknown): { title: string; description: string } {
  return defined(
    (reply as { embeds: { title: string; description: string }[] }).embeds[0],
  );
}

describe('ImportTpReplyService', () => {
  let service: ImportTpReplyService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        ImportTpReplyService,
        TpImportFailureService,
        ErrorListFitService,
        NumberFormatterService,
      ],
    }).compile();
    service = moduleRef.get(ImportTpReplyService);
  });

  it('replies ephemerally', () => {
    const reply = service.build({
      kind: 'roster',
      rosterId: '163386',
      result: team(12),
    });

    expect(reply.flags).toBe(MessageFlags.Ephemeral);
  });

  describe('competition', () => {
    it('summarizes each stage and the era', () => {
      const reply = service.build({
        kind: 'competition',
        tournamentSlug: 's30',
        result: {
          competition: imported(1),
          teams: [
            { rosterId: '1', ...team(12) },
            { rosterId: '2', ...team(11) },
          ],
          participation: imported(2),
          trophyAwards: imported(1),
          extraTrophyAwards: imported(2),
          sppAdjustments: imported(0),
          era: 'Fourth era',
        },
      });

      expect(embed(reply)).toEqual({
        title: 'TP import: competition s30',
        description: [
          '**Completed**',
          'Era: Fourth era',
          '',
          '- Competition: 1 imported',
          '- Teams: 2 of 2 imported, 23 players',
          '- Participation: 2 imported',
          '- Trophy awards: 1 imported',
          '- Extra trophy awards: 2 imported',
          '- SPP adjustments: 0 imported',
        ].join('\n'),
      });
    });

    it('reports an unresolvable era as a failure', () => {
      const reply = service.build({
        kind: 'competition',
        tournamentSlug: 's30',
        result: {
          competition: failedWith('Could not resolve an era'),
          teams: [],
          participation: imported(0),
          trophyAwards: imported(0),
          extraTrophyAwards: imported(0),
          sppAdjustments: imported(0),
          era: undefined,
        },
      });

      expect(embed(reply).description).toBe(
        [
          '**Failed**',
          'Era: not resolved',
          '',
          '- Competition: 0 imported',
          '- Teams: 0 of 0 imported, 0 players',
          '- Participation: 0 imported',
          '- Trophy awards: 0 imported',
          '- Extra trophy awards: 0 imported',
          '- SPP adjustments: 0 imported',
          '',
          '**Errors**',
          '- Competition: Could not resolve an era',
        ].join('\n'),
      );
    });

    it("calls out a team's failure without failing the whole import", () => {
      const reply = service.build({
        kind: 'competition',
        tournamentSlug: 's30',
        result: {
          competition: imported(1),
          teams: [
            {
              rosterId: '163386',
              team: failedWith('no coach'),
              players: imported(0),
              era: undefined,
              teamEra: undefined,
              sppPlayers: [],
            },
          ],
          participation: imported(0),
          trophyAwards: imported(0),
          extraTrophyAwards: imported(0),
          sppAdjustments: imported(0),
          era: 'Fourth era',
        },
      });

      const { description } = embed(reply);
      expect(description.startsWith('**Completed with errors**')).toBe(true);
      expect(description).toContain('- Teams: 0 of 1 imported, 0 players');
      expect(description).toContain('- Team 163386: no coach');
    });

    it("reports the matches backfill when it ran, with each backfilled match's errors", () => {
      const reply = service.build({
        kind: 'competition',
        tournamentSlug: 's30',
        result: {
          competition: imported(1),
          teams: [],
          participation: imported(0),
          trophyAwards: imported(0),
          extraTrophyAwards: imported(0),
          sppAdjustments: imported(0),
          era: 'Fourth era',
          matchesBackfill: {
            success: false,
            imported: 5,
            errors: [{ item: 1, message: 'match 7 not completed' }],
          },
        },
      });

      expect(embed(reply).description).toBe(
        [
          '**Completed with errors**',
          'Era: Fourth era',
          '',
          '- Competition: 1 imported',
          '- Teams: 0 of 0 imported, 0 players',
          '- Participation: 0 imported',
          '- Trophy awards: 0 imported',
          '- Extra trophy awards: 0 imported',
          '- Matches backfill: 5 imported',
          '- SPP adjustments: 0 imported',
          '',
          '**Errors**',
          '- Matches backfill: match 7 not completed',
        ].join('\n'),
      );
    });

    it('reports the planned matches apart from the matches backfill', () => {
      const reply = service.build({
        kind: 'competition',
        tournamentSlug: 's30',
        result: {
          competition: imported(1),
          teams: [],
          participation: imported(0),
          trophyAwards: imported(0),
          extraTrophyAwards: imported(0),
          sppAdjustments: imported(0),
          era: 'Fourth era',
          plannedMatches: {
            success: false,
            imported: 9,
            errors: [{ item: 1, message: 'no team era' }],
            removed: 0,
          },
          matchesBackfill: imported(5),
        },
      });

      const { description } = embed(reply);
      expect(description).toContain(
        [
          '- Extra trophy awards: 0 imported',
          '- Planned matches: 9 imported',
          '- Matches backfill: 5 imported',
        ].join('\n'),
      );
      expect(description).toContain('- Planned matches: no team era');
    });

    it('says how many planned matches were removed', () => {
      const reply = service.build({
        kind: 'competition',
        tournamentSlug: 's30',
        result: {
          competition: imported(1),
          teams: [],
          participation: imported(0),
          trophyAwards: imported(0),
          extraTrophyAwards: imported(0),
          sppAdjustments: imported(0),
          era: 'Fourth era',
          plannedMatches: { ...imported(3), removed: 1 },
        },
      });

      expect(embed(reply).description).toContain(
        '- Planned matches: 3 imported, 1 removed\n',
      );
    });
  });

  describe('match', () => {
    it('summarizes every stage', () => {
      const reply = service.build({
        kind: 'match',
        tournamentSlug: 's30',
        matchId: '576264',
        result: {
          competition: imported(1),
          homeTeam: team(12),
          awayTeam: team(11),
          starPlayerHires: imported(1),
          match: imported(1),
          participation: imported(2),
          events: imported(40),
          outcome: imported(1),
          sppAdjustments: imported(0),
        },
      });

      expect(embed(reply)).toEqual({
        title: 'TP import: match 576264 (s30)',
        description: [
          '**Completed**',
          'Era: Fourth era',
          '',
          '- Competition: 1 imported',
          '- Home team: 1 imported',
          '- Home players: 12 imported',
          '- Away team: 1 imported',
          '- Away players: 11 imported',
          '- Star player hires: 1 imported',
          '- Match: 1 imported',
          '- Participation: 2 imported',
          '- Events: 40 imported',
          '- Outcome: 1 imported',
          '- SPP adjustments: 0 imported',
        ].join('\n'),
      });
    });

    it('fails when the match itself was not imported', () => {
      const reply = service.build({
        kind: 'match',
        tournamentSlug: 's30',
        matchId: '576264',
        result: {
          competition: imported(0),
          homeTeam: team(0),
          awayTeam: team(0),
          starPlayerHires: imported(0),
          match: failedWith('match not completed'),
          participation: imported(0),
          events: imported(0),
          outcome: imported(0),
          sppAdjustments: imported(0),
        },
      });

      const { description } = embed(reply);
      expect(description.startsWith('**Failed**')).toBe(true);
      expect(description).toContain('- Match: match not completed');
    });

    it('lists a star player hire error under its stage', () => {
      const reply = service.build({
        kind: 'match',
        tournamentSlug: 's30',
        matchId: '576264',
        result: {
          competition: imported(1),
          homeTeam: team(12),
          awayTeam: team(11),
          starPlayerHires: failedWith('no catalog characteristics'),
          match: imported(1),
          participation: imported(2),
          events: imported(40),
          outcome: imported(1),
          sppAdjustments: imported(0),
        },
      });

      const { description } = embed(reply);
      expect(description.startsWith('**Completed with errors**')).toBe(true);
      expect(description).toContain(
        '- Star player hires: no catalog characteristics',
      );
    });

    it('reports the competition backfill a match import ran after creating the competition', () => {
      const reply = service.build({
        kind: 'match',
        tournamentSlug: 's30',
        matchId: '576264',
        result: {
          competition: imported(1),
          homeTeam: team(12),
          awayTeam: team(11),
          starPlayerHires: imported(1),
          match: imported(1),
          participation: imported(2),
          events: imported(40),
          outcome: imported(1),
          sppAdjustments: imported(0),
          participantsBackfill: {
            teams: [
              { rosterId: '1', ...team(12) },
              {
                rosterId: '2',
                team: failedWith('no coach'),
                players: imported(0),
                era: undefined,
                teamEra: undefined,
                sppPlayers: [],
              },
            ],
            participation: imported(1),
            trophyAwards: imported(0),
            awardsFetched: 0,
          },
          plannedMatches: imported(4),
          matchesBackfill: imported(6),
          extraTrophyAwards: imported(0),
        },
      });

      expect(embed(reply).description).toBe(
        [
          '**Completed with errors**',
          'Era: Fourth era',
          '',
          '- Competition: 1 imported',
          '- Home team: 1 imported',
          '- Home players: 12 imported',
          '- Away team: 1 imported',
          '- Away players: 11 imported',
          '- Star player hires: 1 imported',
          '- Match: 1 imported',
          '- Participation: 2 imported',
          '- Events: 40 imported',
          '- Outcome: 1 imported',
          '- Backfilled teams: 1 of 2 imported, 12 players',
          '- Backfilled participation: 1 imported',
          '- Backfilled trophy awards: 0 imported',
          '- Backfilled extra trophy awards: 0 imported',
          '- Planned matches: 4 imported',
          '- Matches backfill: 6 imported',
          '- SPP adjustments: 0 imported',
          '',
          '**Errors**',
          '- Team 2: no coach',
        ].join('\n'),
      );
    });
  });

  describe('roster', () => {
    it('summarizes the team, its players and its era', () => {
      const reply = service.build({
        kind: 'roster',
        rosterId: '163386',
        result: team(12),
      });

      expect(embed(reply)).toEqual({
        title: 'TP import: team 163386',
        description: [
          '**Completed**',
          'Era: Fourth era',
          '',
          '- Team: 1 imported',
          '- Players: 12 imported',
        ].join('\n'),
      });
    });

    it('fails when the team was not imported', () => {
      const reply = service.build({
        kind: 'roster',
        rosterId: '163386',
        result: {
          team: failedWith('could not resolve race for code "orc"'),
          players: imported(0),
          era: undefined,
          teamEra: undefined,
          sppPlayers: [],
        },
      });

      expect(embed(reply).description).toBe(
        [
          '**Failed**',
          'Era: not resolved',
          '',
          '- Team: 0 imported',
          '- Players: 0 imported',
          '',
          '**Errors**',
          '- Team: could not resolve race for code "orc"',
        ].join('\n'),
      );
    });
  });

  it("summarizes a match's teams import", () => {
    const reply = service.build({
      kind: 'matchTeams',
      tournamentSlug: 's31',
      matchId: '670570',
      result: { match: imported(0), homeTeam: team(12), awayTeam: team(11) },
    });

    expect(embed(reply)).toEqual({
      title: 'TP import: teams of match 670570 (s31)',
      description: [
        '**Completed**',
        'Era: Fourth era',
        '',
        '- Home team: 1 imported',
        '- Home players: 12 imported',
        '- Away team: 1 imported',
        '- Away players: 11 imported',
      ].join('\n'),
    });
  });

  describe('official teams', () => {
    const write: TpOfficialTeamsImportResult = {
      races: imported(30),
      positions: imported(200),
      characteristics: imported(190),
      keywords: failedWith('unknown keyword Foo'),
      startingSkills: imported(300),
      skillCategories: imported(310),
      positionCharacteristics: [],
    };

    it('summarizes each rules set, calling out stage errors', () => {
      const reply = service.build({
        kind: 'officialTeams',
        result: {
          rulesSets: [
            { rulesSet: 'BB2025', fetch: imported(30), write },
            {
              rulesSet: 'BB2020',
              fetch: failedWith('status 429'),
              write: undefined,
            },
          ],
        },
      });

      expect(embed(reply)).toEqual({
        title: 'TP import: official teams',
        description: [
          '**Completed with errors**',
          '',
          '- Rules set BB2025: fetched 30 races; wrote 30 races, 200 positions, 190 characteristics, 0 keywords, 300 starting skills, 310 skill categories',
          '- Rules set BB2020: fetched 0 races, nothing written',
          '',
          '**Errors**',
          '- Rules set BB2025 keywords: unknown keyword Foo',
          '- Rules set BB2020 fetch: status 429',
        ].join('\n'),
      });
    });

    it('fails when no rules set was written', () => {
      const reply = service.build({
        kind: 'officialTeams',
        result: {
          rulesSets: [
            {
              rulesSet: 'BB2025',
              fetch: failedWith('status 429'),
              write: undefined,
            },
          ],
        },
      });

      expect(embed(reply).description.startsWith('**Failed**')).toBe(true);
    });
  });

  it("lists as many errors as fit Discord's embed limit and says how many were left out", () => {
    const reply = service.build({
      kind: 'competition',
      tournamentSlug: 's30',
      result: {
        competition: imported(1),
        teams: Array.from({ length: 200 }, (_, index) => ({
          rosterId: String(index),
          team: failedWith('x'.repeat(100)),
          players: imported(0),
          era: undefined,
          teamEra: undefined,
          sppPlayers: [],
        })),
        participation: imported(0),
        trophyAwards: imported(0),
        extraTrophyAwards: imported(0),
        sppAdjustments: imported(0),
        era: 'Fourth era',
      },
    });

    const { description } = embed(reply);
    const shown = description
      .split('\n')
      .filter((line) => line.startsWith('- Team ')).length;
    expect(description.length).toBeLessThanOrEqual(MAX_DESCRIPTION_LENGTH);
    expect(shown).toBeGreaterThan(0);
    expect(
      description.endsWith(`…and ${200 - shown} more errors not shown.`),
    ).toBe(true);
  });

  describe('description limit', () => {
    const withEra = (era: string) =>
      embed(
        service.build({
          kind: 'competition',
          tournamentSlug: 's30',
          result: {
            competition: imported(1),
            teams: [],
            participation: imported(0),
            trophyAwards: imported(0),
            extraTrophyAwards: imported(0),
            sppAdjustments: imported(0),
            era,
          },
        }),
      ).description;

    it('keeps a description of exactly the limit whole', () => {
      const baseLength = withEra('').length;
      const description = withEra(
        'x'.repeat(MAX_DESCRIPTION_LENGTH - baseLength),
      );

      expect(description).toHaveLength(MAX_DESCRIPTION_LENGTH);
      expect(description.includes('…')).toBe(false);
      expect(description.startsWith('**Completed**\nEra: xxx')).toBe(true);
      expect(description.endsWith('- SPP adjustments: 0 imported')).toBe(true);
    });

    it('cuts a description one over the limit to the limit, ending in an ellipsis', () => {
      const baseLength = withEra('').length;
      const description = withEra(
        'x'.repeat(MAX_DESCRIPTION_LENGTH - baseLength + 1),
      );

      expect(description).toHaveLength(MAX_DESCRIPTION_LENGTH);
      expect(description.startsWith('**Completed**\nEra: xxx')).toBe(true);
      expect(description.endsWith('…')).toBe(true);
      expect(description.endsWith('- SPP adjustments: 0 imported')).toBe(false);
    });
  });

  describe('collected errors in the channel version', () => {
    const erroring = (message: string, count = 1): TpImportOutcome => ({
      kind: 'roster',
      rosterId: '1',
      result: {
        ...team(2),
        players: {
          success: false,
          imported: 0,
          errors: Array.from({ length: count }, (_, item) => ({
            item,
            message,
          })),
        },
      },
    });

    it('keeps the status and rows but shows only the error count', () => {
      const reply = service.build(erroring('password authentication failed'));

      expect(embed(reply.channelReply).description).toBe(
        [
          '**Completed with errors**',
          'Era: Fourth era',
          '',
          '- Team: 1 imported',
          '- Players: 0 imported',
          '',
          '**Errors**',
          "1 error reported. The details are in the bot's server log.",
        ].join('\n'),
      );
      expect(reply.channelReply).not.toHaveProperty('flags');
    });

    it('keeps the error text out of the channel version but not the private one', () => {
      const reply = service.build(erroring('password authentication failed'));

      expect(JSON.stringify(reply.channelReply)).not.toContain(
        'password authentication failed',
      );
      expect(embed(reply).description).toContain(
        'password authentication failed',
      );
    });

    it('pluralises the count', () => {
      const reply = service.build(erroring('boom', 3));

      expect(embed(reply.channelReply).description).toContain(
        "3 errors reported. The details are in the bot's server log.",
      );
    });

    it('sets no channel version when there are no errors', () => {
      const reply = service.build({
        kind: 'roster',
        rosterId: '1',
        result: team(2),
      });

      expect(reply.channelReply).toBeUndefined();
    });
  });

  describe('unexpected failure', () => {
    it('replies ephemerally with the error message, and generically in the channel', () => {
      expect(
        service.buildUnexpectedFailure(new Error('database down')),
      ).toEqual({
        embeds: [
          {
            title: 'TP import failed',
            description: [
              '**Failed**',
              '',
              '**Errors**',
              '- Unexpected error: database down',
            ].join('\n'),
          },
        ],
        flags: MessageFlags.Ephemeral,
        channelReply: {
          embeds: [
            {
              title: 'TP import failed',
              description: [
                '**Failed**',
                '',
                "The import failed unexpectedly. The details are in the bot's server log.",
              ].join('\n'),
            },
          ],
        },
      });
    });

    it('keeps the error message out of the version posted to the channel', () => {
      const reply = service.buildUnexpectedFailure(
        new Error('password authentication failed'),
      );

      expect(JSON.stringify(reply.channelReply)).not.toContain(
        'password authentication failed',
      );
    });

    it('shows a non-Error as a string', () => {
      expect(
        embed(service.buildUnexpectedFailure('boom')).description.endsWith(
          '- Unexpected error: boom',
        ),
      ).toBe(true);
    });

    it('falls back to the error name when the message is empty', () => {
      const error = new TypeError('');

      expect(
        embed(service.buildUnexpectedFailure(error)).description.endsWith(
          '- Unexpected error: TypeError',
        ),
      ).toBe(true);
    });

    it("cuts a very long message short at Discord's embed limit", () => {
      const { description } = embed(
        service.buildUnexpectedFailure(new Error('x'.repeat(5000))),
      );

      expect(description).toHaveLength(MAX_DESCRIPTION_LENGTH);
      expect(description.endsWith('x…')).toBe(true);
    });
  });

  describe('interrupted', () => {
    it('says the restart interrupted the import, that its data is kept, and to run it again', () => {
      expect(
        service.interrupted('https://tourplay.net/en/blood-bowl/roster/1'),
      ).toEqual({
        embeds: [
          {
            title: 'TP import interrupted',
            description:
              '**Interrupted**\n\nThe bot restarted before the import of https://tourplay.net/en/blood-bowl/roster/1 finished. Data imported so far is kept. Run `/importtp` with the same URL again to finish it.',
          },
        ],
        flags: MessageFlags.Ephemeral,
      });
    });

    it("points to the competition's scores page, which finishes the matches, when given one", () => {
      const { description } = embed(
        service.interrupted(
          'https://tourplay.net/en/blood-bowl/s30',
          'https://tourplay.net/en/blood-bowl/s30/scores',
        ),
      );

      expect(description).toBe(
        "**Interrupted**\n\nThe bot restarted before the import of https://tourplay.net/en/blood-bowl/s30 finished. Data imported so far is kept. Run `/importtp` with the competition's scores page, https://tourplay.net/en/blood-bowl/s30/scores, to finish it: that also imports the competition's matches the import did not reach.",
      );
    });
  });

  describe('blocked', () => {
    it('says TP is blocking requests and when TP is next contacted, privately', () => {
      expect(
        service.blocked(new Date('2026-09-29T12:05:00.000Z'), 403),
      ).toEqual({
        content:
          'TP is blocking requests (HTTP 403), so the import stopped and may have imported partial data. The bot sends TP nothing more until <t:1790683500:f> (<t:1790683500:R>); try again after that.',
        flags: MessageFlags.Ephemeral,
      });
    });

    it('names HTTP 429 when TP kept rate-limiting the request', () => {
      expect(
        service.blocked(new Date('2026-09-29T12:05:00.000Z'), 429).content,
      ).toBe(
        'TP is blocking requests (HTTP 429), so the import stopped and may have imported partial data. The bot sends TP nothing more until <t:1790683500:f> (<t:1790683500:R>); try again after that.',
      );
    });

    it('rounds a retry time with milliseconds up to the next second', () => {
      expect(
        service.blocked(new Date('2026-09-29T12:05:00.001Z'), 403).content,
      ).toContain('<t:1790683501:f>');
    });
  });
});

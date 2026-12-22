import type { InteractionReplyOptions } from 'discord.js';
import { describe, expect, it } from 'vitest';

import {
  mockDatabaseTimeout,
  stubDatabaseTimeoutOnce,
} from '../../database-timeout-mock.test-helpers';
import { DEEPDIVE_COMPETITION_MATCH_COUNTS_TIMEOUT_MESSAGE } from '../../error-messages';
import {
  competitionHeader,
  makeCompetitions,
  makeMatches,
  makeService,
} from './competition-deepdive.test-helpers';

/** The lines after `Dates:` and before `Participating teams:`. */
function linesBetweenDatesAndTeams(
  reply: string | InteractionReplyOptions,
): string[] {
  if (typeof reply === 'string') {
    throw new Error(`Expected an embed reply, got: ${reply}`);
  }
  const lines = (
    reply.embeds?.[0] as { description: string }
  ).description.split('\n');
  const dates = lines.findIndex((line) => line.startsWith('Dates: '));
  const teams = lines.indexOf('Participating teams:');
  expect(dates).toBeGreaterThanOrEqual(0);
  expect(teams).toBeGreaterThan(dates);
  return lines.slice(dates + 1, teams);
}

describe('CompetitionDeepdiveService match counts', () => {
  it('shows the played, scheduled and planned counts between the dates and the teams', async () => {
    const matches = makeMatches({ played: 1234, scheduled: 3, planned: 5 });
    const { service } = await makeService({
      competitions: makeCompetitions({ competition: competitionHeader() }),
      matches,
    });

    expect(linesBetweenDatesAndTeams(await service.resolve(1))).toEqual([
      '',
      'Matches:',
      'Played: 1,234',
      'Scheduled: 3',
      'Planned: 5',
      '',
    ]);
    expect(matches.countByCompetition).toHaveBeenCalledWith(1);
    expect(matches.countUpcomingByCompetition).toHaveBeenCalledWith(1);
  });

  it.each([
    {
      zero: 'played',
      counts: { played: 0, scheduled: 3, planned: 5 },
      expected: ['Scheduled: 3', 'Planned: 5'],
    },
    {
      zero: 'scheduled',
      counts: { played: 12, scheduled: 0, planned: 5 },
      expected: ['Played: 12', 'Planned: 5'],
    },
    {
      zero: 'planned',
      counts: { played: 12, scheduled: 3, planned: 0 },
      expected: ['Played: 12', 'Scheduled: 3'],
    },
  ])(
    'leaves out the $zero line when it is zero',
    async ({ counts, expected }) => {
      const { service } = await makeService({
        competitions: makeCompetitions({ competition: competitionHeader() }),
        matches: makeMatches(counts),
      });

      expect(linesBetweenDatesAndTeams(await service.resolve(1))).toEqual([
        '',
        'Matches:',
        ...expected,
        '',
      ]);
    },
  );

  it('leaves out the whole section when every count is zero', async () => {
    const { service } = await makeService({
      competitions: makeCompetitions({ competition: competitionHeader() }),
      matches: makeMatches({ played: 0, scheduled: 0, planned: 0 }),
    });

    expect(linesBetweenDatesAndTeams(await service.resolve(1))).toEqual(['']);
  });

  it('falls back to the match-counts timeout message when the counts time out', async () => {
    const databaseTimeout = mockDatabaseTimeout();
    // Header, teams, team context and trophies succeed. Without awards there
    // is no trophy-context lookup, so the counts are the fifth call.
    databaseTimeout.run
      .mockImplementationOnce(async (work) => work)
      .mockImplementationOnce(async (work) => work)
      .mockImplementationOnce(async (work) => work)
      .mockImplementationOnce(async (work) => work);
    stubDatabaseTimeoutOnce(databaseTimeout);
    const { service } = await makeService({
      competitions: makeCompetitions({ competition: competitionHeader() }),
      matches: makeMatches({ played: 12 }),
      databaseTimeout,
    });

    await expect(service.resolve(1)).resolves.toBe(
      DEEPDIVE_COMPETITION_MATCH_COUNTS_TIMEOUT_MESSAGE,
    );
  });
});

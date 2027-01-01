import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { NumberFormatterService } from '../../shared/number-formatter.service';
import type { StatsSummaryValues } from './stats-summary-embed.service';
import { StatsSummaryEmbedService } from './stats-summary-embed.service';

const VALUES: StatsSummaryValues = {
  leagues: '3',
  eras: '15',
  externalSystems: 2,
  rulesSets: 5,
  races: 24,
  positions: 120,
  skills: 412,
  keywords: 48,
  coaches: 42,
  competitions: '12 (8 seasons, 4 cups)',
  competitionGroups: 14,
  trophies: 58,
  trophyAwards: { teamAwards: 800, playerAwards: 440 },
  nominations: { byUsers: 8, byBot: 4 },
  teams: 87,
  players: 640,
  matches: { planned: 6, scheduled: 4, played: 1230 },
  matchEvents: 5200,
};

describe('StatsSummaryEmbedService', () => {
  let service: StatsSummaryEmbedService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [StatsSummaryEmbedService, NumberFormatterService],
    }).compile();
    service = moduleRef.get(StatsSummaryEmbedService);
  });

  function renderedLines(values: StatsSummaryValues): string[] {
    const { embeds } = service.render(values) as {
      embeds: { description: string }[];
    };
    return defined(embeds[0]).description.split('\n');
  }

  it.each([
    {
      trophyAwards: { teamAwards: 0, playerAwards: 0 },
      line: 'Trophy awards: 0 (0 team, 0 player)',
    },
    {
      trophyAwards: { teamAwards: 1234, playerAwards: 5678 },
      line: 'Trophy awards: 6,912 (1,234 team, 5,678 player)',
    },
  ])(
    'renders "$line" directly below the trophies',
    ({ trophyAwards, line }) => {
      const lines = renderedLines({ ...VALUES, trophyAwards });

      expect(lines[lines.indexOf('Trophies: 58') + 1]).toBe(line);
    },
  );

  it.each([
    { total: 2, seasons: 1, cups: 1, line: '2 (1 season, 1 cup)' },
    {
      total: 1200,
      seasons: 1200,
      cups: 0,
      line: '1,200 (1,200 seasons, 0 cups)',
    },
  ])('renders competitions as "$line"', ({ total, seasons, cups, line }) => {
    expect(service.competitionsLine(total, seasons, cups)).toBe(line);
  });
});

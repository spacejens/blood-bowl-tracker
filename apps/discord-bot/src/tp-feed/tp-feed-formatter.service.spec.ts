import type { TeamInfo } from '@blood-bowl-tracker/parse-tp-feed';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { NumberFormatterService } from '../shared/number-formatter.service';
import { ErrorListFitService } from '../tp-import/error-list-fit.service';
import { TpFeedFormatterService } from './tp-feed-formatter.service';
import type { TpFeedImportFailure } from './tp-feed-import-result';

const home: TeamInfo = {
  name: 'EVERVAIN EGRETS',
  race: 'High Elf',
  coach: 'Patrick M',
};
const away: TeamInfo = {
  name: 'ROCKET FROM THE TOMBS',
  race: 'Tomb Kings',
  coach: 'Andreas Gunnarsson',
};

describe('TpFeedFormatterService', () => {
  let service: TpFeedFormatterService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpFeedFormatterService,
        ErrorListFitService,
        NumberFormatterService,
      ],
    }).compile();
    service = moduleRef.get(TpFeedFormatterService);
  });

  it('formats a match start', () => {
    expect(
      service.format({
        kind: 'match-start',
        home,
        away,
        link: 'https://tp/m/1',
      }),
    ).toBe(
      'Match started: EVERVAIN EGRETS (High Elf, Patrick M) vs ROCKET FROM THE TOMBS (Tomb Kings, Andreas Gunnarsson) — https://tp/m/1',
    );
  });

  it('formats a scheduled match with its time as TP displays it', () => {
    expect(
      service.format({
        kind: 'match-scheduled',
        home,
        away,
        scheduledText: 'Monday, November 23, 2026 · 5:00:00 PM (UTC +1)',
        link: 'https://tp/m/1',
      }),
    ).toBe(
      'Match scheduled: EVERVAIN EGRETS (High Elf, Patrick M) vs ROCKET FROM THE TOMBS (Tomb Kings, Andreas Gunnarsson), Monday, November 23, 2026 · 5:00:00 PM (UTC +1) — https://tp/m/1',
    );
  });

  it('formats a scheduled match without a time', () => {
    expect(
      service.format({
        kind: 'match-scheduled',
        home,
        away,
        link: 'https://tp/m/1',
      }),
    ).toBe(
      'Match scheduled: EVERVAIN EGRETS (High Elf, Patrick M) vs ROCKET FROM THE TOMBS (Tomb Kings, Andreas Gunnarsson) — https://tp/m/1',
    );
  });

  it('formats a drawn match end', () => {
    expect(
      service.format({
        kind: 'match-end',
        home,
        away,
        homeScore: 1,
        awayScore: 1,
        outcome: 'draw',
        winnerName: undefined,
        link: 'https://tp/m/1',
      }),
    ).toBe(
      'Match ended: EVERVAIN EGRETS (High Elf, Patrick M) drew 1-1 vs ROCKET FROM THE TOMBS (Tomb Kings, Andreas Gunnarsson) — https://tp/m/1',
    );
  });

  it('formats a match end won by the home team', () => {
    expect(
      service.format({
        kind: 'match-end',
        home,
        away,
        homeScore: 3,
        awayScore: 1,
        outcome: 'win',
        winnerName: 'Evervain Egrets',
        link: 'https://tp/m/1',
      }),
    ).toBe(
      'Match ended: Evervain Egrets (High Elf, Patrick M) won 3-1 vs ROCKET FROM THE TOMBS (Tomb Kings, Andreas Gunnarsson) — https://tp/m/1',
    );
  });

  it('formats a match end won by the away team', () => {
    expect(
      service.format({
        kind: 'match-end',
        home,
        away,
        homeScore: 0,
        awayScore: 2,
        outcome: 'win',
        winnerName: 'Rocket From The Tombs',
        link: 'https://tp/m/1',
      }),
    ).toBe(
      'Match ended: Rocket From The Tombs (Tomb Kings, Andreas Gunnarsson) won 2-0 vs EVERVAIN EGRETS (High Elf, Patrick M) — https://tp/m/1',
    );
  });

  it('falls back to the higher-scoring team name when a win has no winner name', () => {
    expect(
      service.format({
        kind: 'match-end',
        home,
        away,
        homeScore: 2,
        awayScore: 0,
        outcome: 'win',
        winnerName: undefined,
        link: 'https://tp/m/1',
      }),
    ).toBe(
      'Match ended: EVERVAIN EGRETS (High Elf, Patrick M) won 2-0 vs ROCKET FROM THE TOMBS (Tomb Kings, Andreas Gunnarsson) — https://tp/m/1',
    );
  });

  it('breaks a tied score by the named winner rather than mislabelling a side as the loser', () => {
    expect(
      service.format({
        kind: 'match-end',
        home,
        away,
        homeScore: 0,
        awayScore: 0,
        outcome: 'win',
        winnerName: 'Rocket From The Tombs',
        link: 'https://tp/m/1',
      }),
    ).toBe(
      'Match ended: Rocket From The Tombs (Tomb Kings, Andreas Gunnarsson) won 0-0 vs EVERVAIN EGRETS (High Elf, Patrick M) — https://tp/m/1',
    );
  });

  it('prefers the score-selected team over a winnerName that conflicts with the score', () => {
    expect(
      service.format({
        kind: 'match-end',
        home,
        away,
        homeScore: 2,
        awayScore: 1,
        outcome: 'win',
        winnerName: 'Rocket From The Tombs',
        link: 'https://tp/m/1',
      }),
    ).toBe(
      'Match ended: EVERVAIN EGRETS (High Elf, Patrick M) won 2-1 vs ROCKET FROM THE TOMBS (Tomb Kings, Andreas Gunnarsson) — https://tp/m/1',
    );
  });

  it.each([
    ['the home team', 'Evervain Egrets', 'Evervain Egrets'],
    ['no winner name', undefined, 'EVERVAIN EGRETS'],
    ['a winner name matching neither team', 'Someone Else', 'EVERVAIN EGRETS'],
  ])(
    'names the home team for a tied win whose winner name is %s',
    (_name, winnerName, printed) => {
      expect(
        service.format({
          kind: 'match-end',
          home,
          away,
          homeScore: 1,
          awayScore: 1,
          outcome: 'win',
          winnerName,
          link: 'https://tp/m/1',
        }),
      ).toBe(
        `Match ended: ${printed} (High Elf, Patrick M) won 1-1 vs ROCKET FROM THE TOMBS (Tomb Kings, Andreas Gunnarsson) — https://tp/m/1`,
      );
    },
  );

  it('formats a new skill/characteristic', () => {
    expect(
      service.format({
        kind: 'new-skill-or-characteristic',
        playerNumber: '8',
        playerName: 'Phothara The Crimson',
        position: 'Tomb Guardian',
        teamName: 'Rocket From The Tombs',
        description: 'Random Primary Guard ★8',
        link: 'https://tp/r/1',
      }),
    ).toBe(
      'New skill/characteristic: #8 Phothara The Crimson (Tomb Guardian, Rocket From The Tombs) — Random Primary Guard ★8 — https://tp/r/1',
    );
  });

  it('formats a hire', () => {
    expect(
      service.format({
        kind: 'hired',
        playerNumber: '3',
        playerName: 'Ragnfred Brownlock',
        position: 'Halfling Hefty',
        teamName: "Satan's Little Helpers",
        link: 'https://tp/r/1',
      }),
    ).toBe(
      "Hired: #3 Ragnfred Brownlock (Halfling Hefty) for Satan's Little Helpers — https://tp/r/1",
    );
  });

  it('formats a firing', () => {
    expect(
      service.format({
        kind: 'fired',
        playerNumber: '10',
        playerName: 'Helmut Cool',
        position: 'Imperial Thrower',
        teamName: 'Bamberger Billy-Böbs',
        link: 'https://tp/r/1',
      }),
    ).toBe(
      'Fired: #10 Helmut Cool (Imperial Thrower) from Bamberger Billy-Böbs — https://tp/r/1',
    );
  });

  it('formats a temporary retirement', () => {
    expect(
      service.format({
        kind: 'temporarily-retired',
        playerNumber: '8',
        playerName: 'Drekavac the Undying',
        position: 'Halfling Hopeful',
        teamName: "Satan's Little Helpers",
        link: 'https://tp/r/1',
      }),
    ).toBe(
      "Temporarily retired: #8 Drekavac the Undying (Halfling Hopeful) of Satan's Little Helpers — https://tp/r/1",
    );
  });

  it('formats a competition trophy announcement', () => {
    expect(
      service.format({
        kind: 'competition-trophy',
        link: 'https://tp/s30/awards',
      }),
    ).toBe('Competition trophy announced — https://tp/s30/awards');
  });

  it('formats a competition news post', () => {
    expect(
      service.format({
        kind: 'competition-news',
        link: 'https://tourplay.net/en/blood-bowl/s31/news',
      }),
    ).toBe(
      'Competition news posted — https://tourplay.net/en/blood-bowl/s31/news',
    );
  });

  it('formats an unrecognized notification as a link back to the message', () => {
    expect(
      service.formatUnrecognized(
        'https://discord.com/channels/910000000000000000/920000000000000000/930000000000000000',
      ),
    ).toBe(
      'Unrecognized TP notification — https://discord.com/channels/910000000000000000/920000000000000000/930000000000000000',
    );
  });

  describe('formatImportFailure', () => {
    it('keeps the link on the headline and lists each error on its own line', () => {
      const failure: TpFeedImportFailure = {
        failed: true,
        headline: 'TP import of team 167242 failed',
        errors: ['Team: no coach', 'Players: unknown position'],
      };

      expect(service.formatImportFailure(failure, 'https://tp/r/167242')).toBe(
        [
          'TP import of team 167242 failed — https://tp/r/167242',
          '- Team: no coach',
          '- Players: unknown position',
        ].join('\n'),
      );
    });

    it('is just the headline and link when there are no errors', () => {
      expect(
        service.formatImportFailure(
          {
            failed: true,
            headline: 'TP import failed: the link is not a TP roster page',
            errors: [],
          },
          'https://tp/x',
        ),
      ).toBe(
        'TP import failed: the link is not a TP roster page — https://tp/x',
      );
    });

    it("lists as many errors as fit Discord's message limit and says how many were left out", () => {
      const text = service.formatImportFailure(
        {
          failed: true,
          headline: 'TP import of competition s31 completed with errors',
          errors: Array.from({ length: 100 }, () => 'x'.repeat(100)),
        },
        'https://tp/c',
      );

      const shown = text
        .split('\n')
        .filter((line) => line.startsWith('- x')).length;
      expect(text.length).toBeLessThanOrEqual(2000);
      expect(
        text.startsWith(
          'TP import of competition s31 completed with errors — https://tp/c\n',
        ),
      ).toBe(true);
      expect(shown).toBeGreaterThan(0);
      expect(text.endsWith(`…and ${100 - shown} more errors not shown.`)).toBe(
        true,
      );
    });

    it('keeps a message that is exactly at the limit unchanged', () => {
      const link = 'https://tp/c';
      const suffix = ` — ${link}`;
      const headline = 'x'.repeat(2000 - suffix.length);

      const text = service.formatImportFailure(
        { failed: true, headline, errors: [] },
        link,
      );

      expect(text).toBe(`${headline}${suffix}`);
      expect(text).toHaveLength(2000);
    });

    it('shows an error line only while the whole message stays within the limit', () => {
      const link = 'https://tp/c';
      const headline = 'TP import failed';
      const headlineLine = `${headline} — ${link}`;
      const budget = 2000 - headlineLine.length - 1;
      // The two rendered lines joined are one character over the budget.
      const second = 'b'.repeat(budget + 1 - '- a'.length - 1 - '- '.length);

      const text = service.formatImportFailure(
        { failed: true, headline, errors: ['a', second] },
        link,
      );

      expect(text).toBe(
        [headlineLine, '- a', '…and 1 more error not shown.'].join('\n'),
      );
    });

    it("hard-truncates a headline that alone passes Discord's message limit", () => {
      const text = service.formatImportFailure(
        { failed: true, headline: 'x'.repeat(2500), errors: [] },
        'https://tp/c',
      );

      expect(text).toHaveLength(2000);
      expect(text.endsWith('…')).toBe(true);
    });
  });

  it('formats a skipped import as its notice and the link', () => {
    expect(
      service.formatImportSkipped(
        'TP import of competition s31 skipped. Already imported: nothing to do',
        'https://tp/c/news',
      ),
    ).toBe(
      'TP import of competition s31 skipped. Already imported: nothing to do — https://tp/c/news',
    );
  });

  it('formats the notice that TP started blocking requests', () => {
    expect(
      service.formatBlocked(new Date('2026-09-29T12:05:00.000Z'), 403),
    ).toBe(
      'TP is blocking requests (HTTP 403) — TP imports are paused until <t:1790683500:f> (<t:1790683500:R>), then retried',
    );
  });

  it('names HTTP 429 in the block notice when TP kept rate-limiting', () => {
    expect(
      service.formatBlocked(new Date('2026-09-29T12:05:00.000Z'), 429),
    ).toBe(
      'TP is blocking requests (HTTP 429) — TP imports are paused until <t:1790683500:f> (<t:1790683500:R>), then retried',
    );
  });

  it('rounds a blocked-until time with milliseconds up to the next second', () => {
    expect(
      service.formatBlocked(new Date('2026-09-29T12:05:00.001Z'), 403),
    ).toContain('<t:1790683501:f>');
  });

  it('formats the notice that TP imports resumed', () => {
    expect(service.formatResumed()).toBe(
      'TP is accepting requests again — TP imports have resumed',
    );
  });
});

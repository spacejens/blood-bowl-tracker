import { TpBlockedError } from '@blood-bowl-tracker/import-tp-server';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import type { TpFeedEvent } from '@blood-bowl-tracker/parse-tp-feed';
import type { TpPageClassification } from '@blood-bowl-tracker/tp-paths';
import { TpPageClassifierService } from '@blood-bowl-tracker/tp-paths';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { MockInstance } from 'vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { DiscordBotConfigService } from '../discord-bot-config.service';
import { SleepService } from '../leader-election/sleep.service';
import { ClockService } from '../shared/clock.service';
import type { TpImportOutcome } from '../tp-import/tp-import-dispatch.service';
import { TpImportDispatchService } from '../tp-import/tp-import-dispatch.service';
import type { TpImportAssessment } from '../tp-import/tp-import-failure.service';
import { TpImportFailureService } from '../tp-import/tp-import-failure.service';
import { TpImportShutdownService } from '../tp-import/tp-import-shutdown.service';
import { TpFeedBlockNoticeService } from './tp-feed-block-notice.service';
import { TpFeedImportService } from './tp-feed-import.service';

const BASE = 'https://tourplay.net/en/blood-bowl/';
const SLUG = 'example-league-season-31';
const MATCH_ID = '0123456789abcdef0123456789abcdef';
const LINK = `${BASE}${SLUG}/match/${MATCH_ID}`;
const TEAM = { name: 'A', race: 'Orc', coach: 'C' };
const SCHEDULED: TpFeedEvent = {
  kind: 'match-scheduled',
  home: TEAM,
  away: TEAM,
  link: LINK,
};
const MATCH_PAGE: TpPageClassification = {
  kind: 'match',
  tournamentSlug: SLUG,
  matchId: MATCH_ID,
};
const ACCEPTING = { page: { ...MATCH_PAGE, acceptUnplayed: true } };
const STORED = {
  kind: 'match',
  tournamentSlug: SLUG,
  matchId: MATCH_ID,
  result: {},
} as TpImportOutcome;
const NOT_RECORDED = {
  kind: 'match',
  tournamentSlug: SLUG,
  matchId: MATCH_ID,
  result: { plannedMatchNotRecorded: true },
} as TpImportOutcome;
const COMPLETED: TpImportAssessment = {
  subject: 'match',
  status: 'completed',
  notes: [],
  rows: [],
  errors: [],
};

describe('TpFeedImportService match scheduled', () => {
  let service: TpFeedImportService;
  let classifier: MockProxy<TpPageClassifierService>;
  let dispatch: MockProxy<TpImportDispatchService>;
  let log: MockInstance<Logger['log']>;

  beforeEach(async () => {
    log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    const config = mock<DiscordBotConfigService>();
    config.getTpFrontendBaseUrl.mockReturnValue(BASE);
    classifier = mock<TpPageClassifierService>();
    classifier.classify.mockReturnValue(MATCH_PAGE);
    dispatch = mock<TpImportDispatchService>();
    dispatch.dispatch.mockResolvedValue(STORED);
    const failure = mock<TpImportFailureService>();
    failure.assess.mockReturnValue(COMPLETED);
    failure.isRealFailure.mockReturnValue(false);
    const sleep = mock<SleepService>();
    sleep.sleep.mockResolvedValue(undefined);
    const clock = mock<ClockService>();
    clock.now.mockReturnValue(new Date('2026-09-29T12:00:00.000Z'));
    const shutdown = mock<TpImportShutdownService>();
    shutdown.register.mockReturnValue({ release: vi.fn() });
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpFeedImportService,
        { provide: DiscordBotConfigService, useValue: config },
        { provide: TpPageClassifierService, useValue: classifier },
        { provide: TpImportDispatchService, useValue: dispatch },
        { provide: TpImportFailureService, useValue: failure },
        { provide: SleepService, useValue: sleep },
        { provide: ClockService, useValue: clock },
        {
          provide: TpFeedBlockNoticeService,
          useValue: mock<TpFeedBlockNoticeService>(),
        },
        { provide: ErrorLogService, useValue: mock<ErrorLogService>() },
        { provide: TpImportShutdownService, useValue: shutdown },
      ],
    }).compile();
    service = moduleRef.get(TpFeedImportService);
    // Compiling the testing module logs too; only the service's logs count.
    log.mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('imports the match, accepting that it is not played yet', async () => {
    await expect(service.enqueue(SCHEDULED)).resolves.toEqual({
      failed: false,
    });
    expect(classifier.classify).toHaveBeenCalledWith(LINK, BASE);
    expect(dispatch.dispatch).toHaveBeenCalledWith(ACCEPTING);
    expect(log).not.toHaveBeenCalled();
  });

  it('still accepts an unplayed match when retrying after a TP block', async () => {
    dispatch.dispatch.mockRejectedValueOnce(
      new TpBlockedError(new Date('2026-09-29T12:05:00.000Z')),
    );

    await expect(service.enqueue(SCHEDULED)).resolves.toEqual({
      failed: false,
    });
    expect(dispatch.dispatch).toHaveBeenCalledTimes(2);
    expect(dispatch.dispatch).toHaveBeenLastCalledWith(ACCEPTING);
  });

  it('fails when the link is not a match page, importing nothing', async () => {
    classifier.classify.mockReturnValue({ kind: 'unknown' });

    await expect(service.enqueue(SCHEDULED)).resolves.toEqual({
      failed: true,
      headline: 'TP import failed: the link is not a TP match page',
      errors: [],
    });
    expect(dispatch.dispatch).not.toHaveBeenCalled();
  });

  it('succeeds, and logs it, when the match was not recorded', async () => {
    dispatch.dispatch.mockResolvedValue(NOT_RECORDED);

    await expect(service.enqueue(SCHEDULED)).resolves.toEqual({
      failed: false,
    });
    expect(log).toHaveBeenCalledWith(
      `Unplayed playoff or qualifier match not recorded — ${LINK}`,
    );
  });

  it('still succeeds when logging that the match was not recorded throws', async () => {
    dispatch.dispatch.mockResolvedValue(NOT_RECORDED);
    log.mockImplementation(() => {
      throw new Error('logger down');
    });

    await expect(service.enqueue(SCHEDULED)).resolves.toEqual({
      failed: false,
    });
  });
});

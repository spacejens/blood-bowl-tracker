import { ErrorLogService } from '@blood-bowl-tracker/logging';
import type { TpFeedEvent } from '@blood-bowl-tracker/parse-tp-feed';
import type { TpPageClassification } from '@blood-bowl-tracker/tp-paths';
import { TpPageClassifierService } from '@blood-bowl-tracker/tp-paths';
import { Test } from '@nestjs/testing';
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
const SLUG = 'tloeg-blood-bowl-league-sasong-31';
const NEWS_LINK = `${BASE}${SLUG}/news`;
const NEWS: TpFeedEvent = { kind: 'competition-news', link: NEWS_LINK };
const TROPHY_LINK = `${BASE}${SLUG}/awards`;
const TROPHY: TpFeedEvent = { kind: 'competition-trophy', link: TROPHY_LINK };
const ROSTER_LINK = `${BASE}roster/999`;
const BLOCKER: TpFeedEvent = {
  kind: 'fired',
  playerNumber: '3',
  playerName: 'P',
  position: 'Lineman',
  teamName: 'A',
  link: ROSTER_LINK,
};
const COMPETITION_PAGE: TpPageClassification = {
  kind: 'competition',
  tournamentSlug: SLUG,
};
const ROSTER_PAGE: TpPageClassification = { kind: 'roster', rosterId: '999' };
const OUTCOME = {
  kind: 'competition',
  tournamentSlug: SLUG,
} as TpImportOutcome;
const COMPLETED: TpImportAssessment = {
  subject: 'competition',
  status: 'completed',
  notes: [],
  rows: [],
  errors: [],
};
const NEW_COMPETITION = {
  page: { kind: 'newCompetition', tournamentSlug: SLUG },
};

/** A promise the test settles by hand. */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

describe('TpFeedImportService competition news', () => {
  let service: TpFeedImportService;
  let classifier: MockProxy<TpPageClassifierService>;
  let dispatch: MockProxy<TpImportDispatchService>;
  let failure: MockProxy<TpImportFailureService>;

  beforeEach(async () => {
    const config = mock<DiscordBotConfigService>();
    config.getTpFrontendBaseUrl.mockReturnValue(BASE);
    classifier = mock<TpPageClassifierService>();
    classifier.classify.mockImplementation((url) =>
      url === ROSTER_LINK ? ROSTER_PAGE : COMPETITION_PAGE,
    );
    dispatch = mock<TpImportDispatchService>();
    dispatch.dispatch.mockResolvedValue(OUTCOME);
    failure = mock<TpImportFailureService>();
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
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("imports a news post's competition only if it is new", async () => {
    await expect(service.enqueue(NEWS)).resolves.toEqual({ failed: false });
    expect(classifier.classify).toHaveBeenCalledWith(NEWS_LINK, BASE);
    expect(dispatch.dispatch).toHaveBeenCalledWith(NEW_COMPETITION);
    expect(failure.assess).toHaveBeenCalledWith(OUTCOME);
  });

  it('fails a news post whose link is not a competition page', async () => {
    classifier.classify.mockReturnValue({ kind: 'unknown' });

    await expect(service.enqueue(NEWS)).resolves.toEqual({
      failed: true,
      headline: 'TP import failed: the link is not a TP competition page',
      errors: [],
    });
    expect(dispatch.dispatch).not.toHaveBeenCalled();
  });

  it('merges news posts for a competition whose news import is already queued', async () => {
    const blocker = deferred<TpImportOutcome>();
    dispatch.dispatch
      .mockReturnValueOnce(blocker.promise)
      .mockResolvedValue(OUTCOME);

    const first = service.enqueue(BLOCKER);
    const one = service.enqueue(NEWS);
    const two = service.enqueue({ ...NEWS });
    blocker.resolve(OUTCOME);

    await Promise.all([first, one, two]);
    expect(dispatch.dispatch).toHaveBeenCalledTimes(2);
  });

  it('does not merge a news post into a queued trophy import of the same competition', async () => {
    const blocker = deferred<TpImportOutcome>();
    dispatch.dispatch
      .mockReturnValueOnce(blocker.promise)
      .mockResolvedValue(OUTCOME);

    const first = service.enqueue(BLOCKER);
    const trophy = service.enqueue(TROPHY);
    const news = service.enqueue(NEWS);
    blocker.resolve(OUTCOME);

    await Promise.all([first, trophy, news]);
    expect(dispatch.dispatch).toHaveBeenCalledTimes(3);
    expect(dispatch.dispatch).toHaveBeenNthCalledWith(2, {
      page: { kind: 'competitionScores', tournamentSlug: SLUG },
    });
    expect(dispatch.dispatch).toHaveBeenNthCalledWith(3, NEW_COMPETITION);
  });
});

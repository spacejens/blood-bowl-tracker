import { ReplyProgressService } from '@blood-bowl-tracker/discord-client';
import type { TpImportProgress } from '@blood-bowl-tracker/import-tp-server';
import {
  TpBlockedError,
  TpRateLimitedError,
} from '@blood-bowl-tracker/import-tp-server';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { defined } from '@blood-bowl-tracker/test-support';
import type { TpPageClassification } from '@blood-bowl-tracker/tp-paths';
import {
  TpPageClassifierService,
  TpTournamentPathsService,
} from '@blood-bowl-tracker/tp-paths';
import { Test } from '@nestjs/testing';
import type {
  ChatInputCommandInteraction,
  InteractionReplyOptions,
} from 'discord.js';
import { ApplicationCommandOptionType, MessageFlags } from 'discord.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DeepMockProxy, MockProxy } from 'vitest-mock-extended';
import { mock, mockDeep } from 'vitest-mock-extended';

import { DiscordBotConfigService } from '../../discord-bot-config.service';
import {
  IMPORT_TP_DISABLED_MESSAGE,
  IMPORT_TP_RESTARTING_MESSAGE,
  IMPORT_TP_RETRIGGER_UNDERWAY_MESSAGE,
  IMPORT_TP_UNDERWAY_MESSAGE,
  IMPORT_TP_UNSUPPORTED_URL_MESSAGE,
} from '../../error-messages';
import type { TpImportOutcome } from '../../tp-import/tp-import-dispatch.service';
import { TpImportDispatchService } from '../../tp-import/tp-import-dispatch.service';
import { TpImportFailureService } from '../../tp-import/tp-import-failure.service';
import {
  type RunningTpImport,
  type TpImportRegistration,
  TpImportShutdownService,
} from '../../tp-import/tp-import-shutdown.service';
import { SlashCommandRegistryService } from '../slash-command-registry.service';
import { ImportTpCommandService } from './import-tp-command.service';
import { ImportTpProgressService } from './import-tp-progress.service';
import { ImportTpReplyService } from './import-tp-reply.service';

const BASE = 'https://tourplay.net/en/blood-bowl/';
const ROSTER_URL = `${BASE}roster/163386`;
const ROSTER_PAGE: TpPageClassification = {
  kind: 'roster',
  rosterId: '163386',
};
const OUTCOME = { kind: 'roster', rosterId: '163386' } as TpImportOutcome;
const REPLY: InteractionReplyOptions = {
  embeds: [],
  flags: MessageFlags.Ephemeral,
};
const FAILURE_REPLY: InteractionReplyOptions = {
  embeds: [{ title: 'TP import failed' }],
  flags: MessageFlags.Ephemeral,
};
const INTERRUPTED_REPLY: InteractionReplyOptions = {
  embeds: [{ title: 'TP import interrupted' }],
  flags: MessageFlags.Ephemeral,
};

const BLOCKED = new TpBlockedError(new Date('2026-09-29T12:05:00.000Z'));

/** An `/importtp` invocation with the given option values. */
function interaction(options: {
  url?: string;
  era?: string;
}): DeepMockProxy<ChatInputCommandInteraction> {
  const values = new Map<string, string | undefined>([
    ['url', options.url],
    ['era', options.era],
  ]);
  const mocked = mockDeep<ChatInputCommandInteraction>();
  mocked.options.getString.mockImplementation(
    (name: string) => values.get(name) ?? null,
  );
  return mocked;
}

/** A promise the test settles by hand. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((settle, fail) => {
    resolve = settle;
    reject = fail;
  });
  return { promise, resolve, reject };
}

describe('ImportTpCommandService', () => {
  let service: ImportTpCommandService;
  let config: MockProxy<DiscordBotConfigService>;
  let classifier: MockProxy<TpPageClassifierService>;
  let dispatch: MockProxy<TpImportDispatchService>;
  let reply: MockProxy<ImportTpReplyService>;
  let progress: MockProxy<ImportTpProgressService>;
  let failure: MockProxy<TpImportFailureService>;
  let registry: DeepMockProxy<SlashCommandRegistryService>;
  let errorLog: MockProxy<ErrorLogService>;
  let shutdown: MockProxy<TpImportShutdownService>;
  let registration: MockProxy<TpImportRegistration>;
  let replyProgress: MockProxy<ReplyProgressService>;
  let tournamentPaths: MockProxy<TpTournamentPathsService>;

  beforeEach(async () => {
    config = mock<DiscordBotConfigService>();
    config.getTpFrontendBaseUrl.mockReturnValue(BASE);
    config.getTpScrapingEnabled.mockReturnValue(true);
    classifier = mock<TpPageClassifierService>();
    classifier.classify.mockReturnValue(ROSTER_PAGE);
    dispatch = mock<TpImportDispatchService>();
    dispatch.dispatch.mockResolvedValue(OUTCOME);
    reply = mock<ImportTpReplyService>();
    reply.build.mockReturnValue(REPLY);
    progress = mock<ImportTpProgressService>();
    progress.settle.mockResolvedValue(undefined);
    failure = mock<TpImportFailureService>();
    failure.assess.mockReturnValue({
      subject: 'team 163386',
      status: 'completed',
      notes: [],
      rows: [],
      errors: [],
    });
    registry = mockDeep<SlashCommandRegistryService>();
    errorLog = mock<ErrorLogService>();
    registration = mock<TpImportRegistration>();
    shutdown = mock<TpImportShutdownService>();
    shutdown.register.mockReturnValue(registration);
    replyProgress = mock<ReplyProgressService>();
    replyProgress.replace.mockResolvedValue(undefined);
    reply.interrupted.mockReturnValue(INTERRUPTED_REPLY);
    tournamentPaths = mock<TpTournamentPathsService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        ImportTpCommandService,
        { provide: DiscordBotConfigService, useValue: config },
        { provide: TpPageClassifierService, useValue: classifier },
        { provide: TpImportDispatchService, useValue: dispatch },
        { provide: ImportTpReplyService, useValue: reply },
        { provide: ImportTpProgressService, useValue: progress },
        { provide: TpImportFailureService, useValue: failure },
        { provide: SlashCommandRegistryService, useValue: registry },
        { provide: ErrorLogService, useValue: errorLog },
        { provide: TpImportShutdownService, useValue: shutdown },
        { provide: ReplyProgressService, useValue: replyProgress },
        { provide: TpTournamentPathsService, useValue: tournamentPaths },
      ],
    }).compile();
    service = moduleRef.get(ImportTpCommandService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('registers itself on module init', () => {
    service.onModuleInit();

    expect(registry.register).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'importtp' }),
    );
  });

  it('registers itself on module init even when TP scraping is disabled', () => {
    config.getTpScrapingEnabled.mockReturnValue(false);

    service.onModuleInit();

    expect(registry.register).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'importtp' }),
    );
    expect(config.getTpScrapingEnabled).not.toHaveBeenCalled();
  });

  it('fails module init, registering nothing, when a required TP setting is missing', () => {
    config.getTpFrontendBaseUrl.mockImplementation(() => {
      throw new Error('TP_FRONTEND_BASE_URL is not configured');
    });

    expect(() => {
      service.onModuleInit();
    }).toThrow('TP_FRONTEND_BASE_URL is not configured');
    expect(registry.register).not.toHaveBeenCalled();
  });

  it('is an admin-restricted, deferred command with a required url and an optional era', () => {
    const command = service.buildCommand();

    expect(command.name).toBe('importtp');
    expect(command.description).toBe(
      'Admin: Import a TP competition, match, team or official teams page',
    );
    expect(command.restrictedRole).toBe('admin');
    expect(command.deferEphemeral).toBe(true);
    expect(command.postToChannelWhenReplyExpires).toBe(true);
    expect(command.deferredMessage).toBe(IMPORT_TP_UNDERWAY_MESSAGE);
    expect(command.retriggerDeferredMessage).toBe(
      IMPORT_TP_RETRIGGER_UNDERWAY_MESSAGE,
    );
    expect(command.retriggerDeferredMessage).not.toContain('new message');
    expect(command.options).toEqual([
      expect.objectContaining({
        name: 'url',
        type: ApplicationCommandOptionType.String,
        required: true,
      }),
      expect.objectContaining({
        name: 'era',
        type: ApplicationCommandOptionType.String,
      }),
    ]);
    expect(defined(command.options?.[1])).not.toHaveProperty('required', true);
  });

  it('classifies the URL against the configured frontend, imports it, and replies with the summary', async () => {
    await expect(
      service.execute(interaction({ url: ROSTER_URL })),
    ).resolves.toBe(REPLY);

    expect(classifier.classify).toHaveBeenCalledWith(ROSTER_URL, BASE);
    expect(dispatch.dispatch).toHaveBeenCalledWith({
      page: ROSTER_PAGE,
      era: undefined,
      onProgress: expect.any(Function) as unknown,
    });
    expect(reply.build).toHaveBeenCalledWith(OUTCOME);
  });

  it('leaves the underway reply to the dispatcher, never editing the reply itself', async () => {
    const invocation = interaction({ url: ROSTER_URL });

    await expect(service.execute(invocation)).resolves.toBe(REPLY);
    expect(invocation.editReply).not.toHaveBeenCalled();
  });

  it('passes a given era through, trimmed', async () => {
    await service.execute(
      interaction({ url: ROSTER_URL, era: ' Fourth era ' }),
    );

    expect(dispatch.dispatch).toHaveBeenCalledWith({
      page: ROSTER_PAGE,
      era: 'Fourth era',
      onProgress: expect.any(Function) as unknown,
    });
  });

  it('treats a blank era as not given', async () => {
    await service.execute(interaction({ url: ROSTER_URL, era: '   ' }));

    expect(dispatch.dispatch).toHaveBeenCalledWith({
      page: ROSTER_PAGE,
      era: undefined,
      onProgress: expect.any(Function) as unknown,
    });
  });

  it('accepts an unplayed match for a match page', async () => {
    const page: TpPageClassification = {
      kind: 'match',
      tournamentSlug: 's30',
      matchId: '7',
    };
    classifier.classify.mockReturnValue(page);

    await service.execute(interaction({ url: `${BASE}s30/match/7` }));

    expect(dispatch.dispatch).toHaveBeenCalledWith({
      page: { ...page, acceptUnplayed: true },
      era: undefined,
      onProgress: expect.any(Function) as unknown,
    });
  });

  it('replies with an ephemeral error, importing nothing, for a URL that is no importable TP page', async () => {
    classifier.classify.mockReturnValue({ kind: 'unknown' });
    const invocation = interaction({ url: 'https://example.com/' });

    await expect(service.execute(invocation)).resolves.toEqual({
      content: IMPORT_TP_UNSUPPORTED_URL_MESSAGE,
      flags: MessageFlags.Ephemeral,
    });
    expect(dispatch.dispatch).not.toHaveBeenCalled();
    expect(invocation.editReply).not.toHaveBeenCalled();
  });

  it('replies that TP scraping is disabled, classifying and importing nothing, when it is switched off', async () => {
    config.getTpScrapingEnabled.mockReturnValue(false);
    const invocation = interaction({ url: ROSTER_URL });

    await expect(service.execute(invocation)).resolves.toEqual({
      content: IMPORT_TP_DISABLED_MESSAGE,
      flags: MessageFlags.Ephemeral,
    });
    expect(invocation.editReply).not.toHaveBeenCalled();
    expect(classifier.classify).not.toHaveBeenCalled();
    expect(dispatch.dispatch).not.toHaveBeenCalled();
    expect(reply.build).not.toHaveBeenCalled();
  });

  it("reports the import's progress against the invoking interaction", async () => {
    const invocation = interaction({ url: ROSTER_URL });
    await service.execute(invocation);
    const [{ onProgress }] = defined(dispatch.dispatch.mock.calls[0]);
    const report: TpImportProgress = { stage: 'teams', done: 1, total: 2 };

    onProgress?.(report);

    expect(progress.report).toHaveBeenCalledWith(invocation, report);
  });

  it('waits for the last progress update before returning the result', async () => {
    let finish!: () => void;
    progress.settle.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    const invocation = interaction({ url: ROSTER_URL });
    let returned = false;
    const executing = service.execute(invocation).then((result) => {
      returned = true;
      return result;
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(returned).toBe(false);

    finish();

    await expect(executing).resolves.toBe(REPLY);
    expect(progress.settle).toHaveBeenCalledWith(invocation);
  });

  it('settles the progress when TP blocks the import', async () => {
    dispatch.dispatch.mockRejectedValue(BLOCKED);
    const invocation = interaction({ url: ROSTER_URL });

    await service.execute(invocation);

    expect(progress.settle).toHaveBeenCalledWith(invocation);
  });

  it('settles the progress when the import throws unexpectedly', async () => {
    dispatch.dispatch.mockRejectedValue(new Error('database unreachable'));
    reply.buildUnexpectedFailure.mockReturnValue(FAILURE_REPLY);
    const invocation = interaction({ url: ROSTER_URL });

    await expect(service.execute(invocation)).resolves.toBe(FAILURE_REPLY);
    expect(progress.settle).toHaveBeenCalledWith(invocation);
  });

  it('shows no progress for a URL it cannot import', async () => {
    classifier.classify.mockReturnValue({ kind: 'unknown' });

    await service.execute(interaction({ url: 'https://example.com/' }));

    expect(progress.report).not.toHaveBeenCalled();
    expect(progress.settle).not.toHaveBeenCalled();
  });

  it('answers with the block reply when TP is blocking requests', async () => {
    const retryAt = new Date('2026-09-29T12:05:00.000Z');
    const blockedReply: InteractionReplyOptions = {
      content: 'blocked',
      flags: MessageFlags.Ephemeral,
    };
    dispatch.dispatch.mockRejectedValue(new TpBlockedError(retryAt));
    reply.blocked.mockReturnValue(blockedReply);

    const warn = vi
      .spyOn(service['logger'], 'warn')
      .mockImplementation(() => undefined);

    await expect(
      service.execute(interaction({ url: ROSTER_URL })),
    ).resolves.toBe(blockedReply);
    expect(reply.blocked).toHaveBeenCalledWith(retryAt, 403);
    expect(reply.build).not.toHaveBeenCalled();
    expect(reply.buildUnexpectedFailure).not.toHaveBeenCalled();
    expect(errorLog.logError).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      `/importtp of ${ROSTER_URL} stopped: TP is refusing requests (HTTP 403); TP may next be tried after 2026-09-29T12:05:00.000Z`,
    );
  });

  it('answers with the block reply, naming HTTP 429, when TP kept rate-limiting', async () => {
    const retryAt = new Date('2026-09-29T12:05:00.000Z');
    const blockedReply: InteractionReplyOptions = {
      content: 'blocked',
      flags: MessageFlags.Ephemeral,
    };
    dispatch.dispatch.mockRejectedValue(new TpRateLimitedError(retryAt));
    reply.blocked.mockReturnValue(blockedReply);

    const warn = vi
      .spyOn(service['logger'], 'warn')
      .mockImplementation(() => undefined);

    await expect(
      service.execute(interaction({ url: ROSTER_URL })),
    ).resolves.toBe(blockedReply);
    expect(reply.blocked).toHaveBeenCalledWith(retryAt, 429);
    expect(errorLog.logError).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      `/importtp of ${ROSTER_URL} stopped: TP is refusing requests (HTTP 429); TP may next be tried after 2026-09-29T12:05:00.000Z`,
    );
  });

  it('replies with the unexpected-failure embed, and logs, when the import throws', async () => {
    const error = new Error('database down');
    dispatch.dispatch.mockRejectedValue(error);
    reply.buildUnexpectedFailure.mockReturnValue(FAILURE_REPLY);

    await expect(
      service.execute(interaction({ url: ROSTER_URL })),
    ).resolves.toBe(FAILURE_REPLY);
    expect(reply.buildUnexpectedFailure).toHaveBeenCalledWith(error);
    expect(reply.build).not.toHaveBeenCalled();
    expect(errorLog.logError).toHaveBeenCalledWith(
      service['logger'],
      `/importtp of ${ROSTER_URL} failed unexpectedly`,
      error,
    );
  });

  it('logs the errors the import collected, once, without logging an error', async () => {
    const warn = vi
      .spyOn(service['logger'], 'warn')
      .mockImplementation(() => undefined);
    failure.assess.mockReturnValue({
      subject: 'team 163386',
      status: 'completedWithErrors',
      notes: [],
      rows: [],
      errors: [
        { label: 'Players', message: 'duplicate key' },
        { label: 'Team', message: 'bad era' },
      ],
    });

    await service.execute(interaction({ url: ROSTER_URL }));

    expect(failure.assess).toHaveBeenCalledWith(OUTCOME);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      `/importtp of ${ROSTER_URL} collected 2 error(s):\n- Players: duplicate key\n- Team: bad era`,
    );
    expect(errorLog.logError).not.toHaveBeenCalled();
  });

  it('logs nothing when the import collected no errors', async () => {
    const warn = vi
      .spyOn(service['logger'], 'warn')
      .mockImplementation(() => undefined);

    await service.execute(interaction({ url: ROSTER_URL }));

    expect(warn).not.toHaveBeenCalled();
  });

  it('passes a non-Error rejection to the reply and to the error log', async () => {
    dispatch.dispatch.mockRejectedValue('boom');
    reply.buildUnexpectedFailure.mockReturnValue(FAILURE_REPLY);

    await expect(
      service.execute(interaction({ url: ROSTER_URL })),
    ).resolves.toBe(FAILURE_REPLY);
    expect(reply.buildUnexpectedFailure).toHaveBeenCalledWith('boom');
    expect(reply.build).not.toHaveBeenCalled();
    expect(errorLog.logError).toHaveBeenCalledWith(
      service['logger'],
      `/importtp of ${ROSTER_URL} failed unexpectedly`,
      'boom',
    );
  });

  describe('shutdown', () => {
    /** The import registered by the last execute. */
    const registered = (): RunningTpImport =>
      defined(shutdown.register.mock.calls[0]?.[0]);

    it('replies that the bot is restarting, importing nothing, once shutdown has begun', async () => {
      shutdown.register.mockReturnValue(undefined);

      const result = await service.execute(interaction({ url: ROSTER_URL }));

      expect(result).toEqual({
        content: IMPORT_TP_RESTARTING_MESSAGE,
        flags: MessageFlags.Ephemeral,
      });
      expect(dispatch.dispatch).not.toHaveBeenCalled();
    });

    it('registers the import, describing its URL, and releases it once it finished', async () => {
      const pending = deferred<TpImportOutcome>();
      dispatch.dispatch.mockReturnValue(pending.promise);

      const executing = service.execute(interaction({ url: ROSTER_URL }));
      expect(registered().description).toBe(`/importtp of ${ROSTER_URL}`);
      expect(registration.release).not.toHaveBeenCalled();
      pending.resolve(OUTCOME);
      await executing;

      expect(registration.release).toHaveBeenCalledTimes(1);
    });

    it('releases the registration when the import throws', async () => {
      dispatch.dispatch.mockRejectedValue(new Error('db down'));
      reply.buildUnexpectedFailure.mockReturnValue(FAILURE_REPLY);

      await service.execute(interaction({ url: ROSTER_URL }));

      expect(registration.release).toHaveBeenCalledTimes(1);
    });

    it('registers nothing for a URL it cannot import or while TP scraping is off', async () => {
      classifier.classify.mockReturnValue({
        kind: 'unknown',
      });
      await service.execute(interaction({ url: 'https://example.com' }));
      config.getTpScrapingEnabled.mockReturnValue(false);
      await service.execute(interaction({ url: ROSTER_URL }));

      expect(shutdown.register).not.toHaveBeenCalled();
    });

    it('when interrupted, settles the progress, then replaces the reply with the interrupted message', async () => {
      dispatch.dispatch.mockReturnValue(
        new Promise<TpImportOutcome>(() => undefined),
      );
      const invocation = interaction({ url: ROSTER_URL });
      const order: string[] = [];
      progress.settle.mockImplementation(() => {
        order.push('settle');
        return Promise.resolve();
      });
      replyProgress.replace.mockImplementation(() => {
        order.push('replace');
        return Promise.resolve();
      });

      void service.execute(invocation);
      await expect(registered().onInterrupted()).resolves.toBe(true);

      expect(reply.interrupted).toHaveBeenCalledWith(ROSTER_URL, undefined);
      expect(replyProgress.replace).toHaveBeenCalledWith(
        invocation,
        INTERRUPTED_REPLY,
      );
      expect(order).toEqual(['settle', 'replace']);
    });

    it.each<[string, TpPageClassification]>([
      ['competition', { kind: 'competition', tournamentSlug: 's30' }],
      ['match', { kind: 'match', tournamentSlug: 's30', matchId: '7' }],
    ])(
      "points an interrupted %s import to its competition's scores page",
      async (_label, page) => {
        classifier.classify.mockReturnValue(page);
        tournamentPaths.scoresFrontendUrl.mockReturnValue(`${BASE}s30/scores`);
        dispatch.dispatch.mockReturnValue(
          new Promise<TpImportOutcome>(() => undefined),
        );

        void service.execute(interaction({ url: `${BASE}s30/match/7` }));
        await registered().onInterrupted();

        expect(tournamentPaths.scoresFrontendUrl).toHaveBeenCalledWith(
          BASE,
          's30',
        );
        expect(reply.interrupted).toHaveBeenCalledWith(
          `${BASE}s30/match/7`,
          `${BASE}s30/scores`,
        );
      },
    );

    it('names no other page for an interrupted scores page import, whose own URL finishes it', async () => {
      classifier.classify.mockReturnValue({
        kind: 'competitionScores',
        tournamentSlug: 's30',
      });
      dispatch.dispatch.mockReturnValue(
        new Promise<TpImportOutcome>(() => undefined),
      );

      void service.execute(interaction({ url: `${BASE}s30/scores` }));
      await registered().onInterrupted();

      expect(reply.interrupted).toHaveBeenCalledWith(
        `${BASE}s30/scores`,
        undefined,
      );
    });

    it('returns the interrupted message, not the result, when the import finishes after the interruption', async () => {
      const pending = deferred<TpImportOutcome>();
      dispatch.dispatch.mockReturnValue(pending.promise);

      const executing = service.execute(interaction({ url: ROSTER_URL }));
      await registered().onInterrupted();
      pending.resolve(OUTCOME);

      await expect(executing).resolves.toBe(INTERRUPTED_REPLY);
    });

    it('returns the interrupted message only once its replacement settled, when the import finishes meanwhile', async () => {
      const pending = deferred<TpImportOutcome>();
      dispatch.dispatch.mockReturnValue(pending.promise);
      const replacing = deferred<undefined>();
      replyProgress.replace.mockReturnValue(replacing.promise);

      let returned = false;
      const executing = service
        .execute(interaction({ url: ROSTER_URL }))
        .then((result) => {
          returned = true;
          return result;
        });
      const interrupted = registered().onInterrupted();
      await vi.waitFor(() => {
        expect(replyProgress.replace).toHaveBeenCalledTimes(1);
      });
      pending.resolve(OUTCOME);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(returned).toBe(false);
      replacing.resolve(undefined);

      await expect(executing).resolves.toBe(INTERRUPTED_REPLY);
      await expect(interrupted).resolves.toBe(true);
    });

    it('still returns the interrupted message when replacing the reply with it rejected', async () => {
      const pending = deferred<TpImportOutcome>();
      dispatch.dispatch.mockReturnValue(pending.promise);
      replyProgress.replace.mockRejectedValue(new Error('gateway gone'));

      const executing = service.execute(interaction({ url: ROSTER_URL }));
      await expect(registered().onInterrupted()).rejects.toThrow(
        'gateway gone',
      );
      pending.resolve(OUTCOME);

      await expect(executing).resolves.toBe(INTERRUPTED_REPLY);
    });

    it('returns the interrupted message when the import throws after the interruption', async () => {
      const pending = deferred<TpImportOutcome>();
      dispatch.dispatch.mockReturnValue(pending.promise);
      reply.buildUnexpectedFailure.mockReturnValue(FAILURE_REPLY);

      const executing = service.execute(interaction({ url: ROSTER_URL }));
      await registered().onInterrupted();
      pending.reject(new Error('connection closed'));

      await expect(executing).resolves.toBe(INTERRUPTED_REPLY);
    });

    it('releases the registration when TP blocks the import', async () => {
      dispatch.dispatch.mockRejectedValue(BLOCKED);

      await service.execute(interaction({ url: ROSTER_URL }));

      expect(registration.release).toHaveBeenCalledTimes(1);
    });

    it('leaves the result to the dispatcher when the bot is not shutting down', async () => {
      shutdown.isShuttingDown.mockReturnValue(false);

      await expect(
        service.execute(interaction({ url: ROSTER_URL })),
      ).resolves.toBe(REPLY);

      expect(replyProgress.replace).not.toHaveBeenCalled();
    });

    describe('when shutdown begins while the import runs', () => {
      beforeEach(() => {
        shutdown.isShuttingDown.mockReturnValue(true);
      });

      /** Records the order of settling, replacing and releasing. */
      function recordOrder(): string[] {
        const order: string[] = [];
        progress.settle.mockImplementation(() => {
          order.push('settle');
          return Promise.resolve();
        });
        replyProgress.replace.mockImplementation(() => {
          order.push('replace');
          return Promise.resolve();
        });
        registration.release.mockImplementation(() => {
          order.push('release');
        });
        return order;
      }

      it('delivers the result itself, after settling the progress and before releasing the registration', async () => {
        const order = recordOrder();
        const invocation = interaction({ url: ROSTER_URL });

        await expect(service.execute(invocation)).resolves.toBe(REPLY);

        expect(replyProgress.replace).toHaveBeenCalledWith(invocation, REPLY);
        expect(order).toEqual(['settle', 'replace', 'release']);
      });

      it('delivers the block reply before releasing the registration', async () => {
        const blockedReply: InteractionReplyOptions = {
          content: 'blocked',
          flags: MessageFlags.Ephemeral,
        };
        dispatch.dispatch.mockRejectedValue(BLOCKED);
        reply.blocked.mockReturnValue(blockedReply);
        const order = recordOrder();
        const invocation = interaction({ url: ROSTER_URL });

        await expect(service.execute(invocation)).resolves.toBe(blockedReply);

        expect(replyProgress.replace).toHaveBeenCalledWith(
          invocation,
          blockedReply,
        );
        expect(order).toEqual(['settle', 'replace', 'release']);
      });

      it('delivers the unexpected-failure reply before releasing the registration', async () => {
        dispatch.dispatch.mockRejectedValue(new Error('database down'));
        reply.buildUnexpectedFailure.mockReturnValue(FAILURE_REPLY);
        const order = recordOrder();
        const invocation = interaction({ url: ROSTER_URL });

        await expect(service.execute(invocation)).resolves.toBe(FAILURE_REPLY);

        expect(replyProgress.replace).toHaveBeenCalledWith(
          invocation,
          FAILURE_REPLY,
        );
        expect(order).toEqual(['settle', 'replace', 'release']);
      });

      it('releases the registration should `replace` ever reject while delivering the result', async () => {
        replyProgress.replace.mockRejectedValue(new Error('gateway gone'));

        await expect(
          service.execute(interaction({ url: ROSTER_URL })),
        ).rejects.toThrow('gateway gone');

        expect(registration.release).toHaveBeenCalledTimes(1);
      });

      it('does not deliver the result again when the import was interrupted first', async () => {
        const pending = deferred<TpImportOutcome>();
        dispatch.dispatch.mockReturnValue(pending.promise);
        const invocation = interaction({ url: ROSTER_URL });

        const executing = service.execute(invocation);
        await registered().onInterrupted();
        pending.resolve(OUTCOME);

        await expect(executing).resolves.toBe(INTERRUPTED_REPLY);
        expect(replyProgress.replace).toHaveBeenCalledTimes(1);
        expect(replyProgress.replace).toHaveBeenCalledWith(
          invocation,
          INTERRUPTED_REPLY,
        );
      });

      it('reports nothing, and still returns the result, when interrupted while delivering it', async () => {
        const delivering = deferred<undefined>();
        replyProgress.replace.mockReturnValue(delivering.promise);
        const invocation = interaction({ url: ROSTER_URL });

        const executing = service.execute(invocation);
        await vi.waitFor(() => {
          expect(replyProgress.replace).toHaveBeenCalledTimes(1);
        });
        const interrupted = registered().onInterrupted();
        delivering.resolve(undefined);

        await expect(interrupted).resolves.toBe(false);
        await expect(executing).resolves.toBe(REPLY);
        expect(replyProgress.replace).toHaveBeenCalledTimes(1);
        expect(reply.interrupted).not.toHaveBeenCalled();
        expect(registration.release).toHaveBeenCalledTimes(1);
      });

      it('waits for the result to be delivered when interrupted while delivering it', async () => {
        const delivering = deferred<undefined>();
        replyProgress.replace.mockReturnValue(delivering.promise);

        const executing = service.execute(interaction({ url: ROSTER_URL }));
        await vi.waitFor(() => {
          expect(replyProgress.replace).toHaveBeenCalledTimes(1);
        });
        let interruptDone = false;
        const interrupted = registered()
          .onInterrupted()
          .then(() => {
            interruptDone = true;
          });
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(interruptDone).toBe(false);
        delivering.resolve(undefined);
        await interrupted;

        expect(interruptDone).toBe(true);
        await expect(executing).resolves.toBe(REPLY);
        expect(replyProgress.replace).toHaveBeenCalledTimes(1);
      });

      it('resolves, sending nothing more, when interrupted while a delivery that rejects is underway', async () => {
        const delivering = deferred<undefined>();
        replyProgress.replace.mockReturnValue(delivering.promise);

        const executing = service.execute(interaction({ url: ROSTER_URL }));
        await vi.waitFor(() => {
          expect(replyProgress.replace).toHaveBeenCalledTimes(1);
        });
        const interrupted = registered().onInterrupted();
        delivering.reject(new Error('gateway gone'));

        await expect(interrupted).resolves.toBe(false);
        await expect(executing).rejects.toThrow('gateway gone');
        expect(replyProgress.replace).toHaveBeenCalledTimes(1);
      });
    });
  });
});

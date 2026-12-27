import { ReplyProgressService } from '@blood-bowl-tracker/discord-client';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Test } from '@nestjs/testing';
import type { ChatInputCommandInteraction } from 'discord.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { IMPORT_TP_PROGRESS_MESSAGE } from '../../error-messages';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import {
  IMPORT_TP_PROGRESS_INTERVAL_MS,
  ImportTpProgressService,
} from './import-tp-progress.service';

const INTERVAL = IMPORT_TP_PROGRESS_INTERVAL_MS;
const TOP = `${IMPORT_TP_PROGRESS_MESSAGE}\n\n`;

describe('ImportTpProgressService', () => {
  let service: ImportTpProgressService;
  let replyProgress: MockProxy<ReplyProgressService>;
  let errorLog: MockProxy<ErrorLogService>;
  let interaction: ChatInputCommandInteraction;

  beforeEach(async () => {
    vi.useFakeTimers();
    replyProgress = mock<ReplyProgressService>();
    replyProgress.update.mockResolvedValue(undefined);
    errorLog = mock<ErrorLogService>();
    interaction = mock<ChatInputCommandInteraction>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        ImportTpProgressService,
        NumberFormatterService,
        { provide: ReplyProgressService, useValue: replyProgress },
        { provide: ErrorLogService, useValue: errorLog },
      ],
    }).compile();
    service = moduleRef.get(ImportTpProgressService);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows the first stage at once, under the full progress text', async () => {
    service.report(interaction, { stage: 'teams', done: 0, total: 12 });
    await service.settle(interaction);

    expect(replyProgress.update.mock.calls).toEqual([
      [interaction, `${TOP}Teams: 0/12`],
    ]);
  });

  it('groups large progress counts with thousands separators', async () => {
    service.report(interaction, { stage: 'matches', done: 1234, total: 12000 });
    await service.settle(interaction);

    expect(replyProgress.update.mock.calls).toEqual([
      [interaction, `${TOP}Matches: 1,234/12,000`],
    ]);
  });

  it('ticks a finished stage and keeps it above the next one', async () => {
    service.report(interaction, { stage: 'teams', done: 12, total: 12 });
    await vi.advanceTimersByTimeAsync(INTERVAL);
    service.report(interaction, { stage: 'matches', done: 3, total: 22 });
    await service.settle(interaction);

    expect(replyProgress.update).toHaveBeenLastCalledWith(
      interaction,
      `${TOP}Teams: 12/12 ✓\nMatches: 3/22`,
    );
  });

  it('sends at most one update per interval, then the latest state', async () => {
    service.report(interaction, { stage: 'teams', done: 0, total: 3 });
    service.report(interaction, { stage: 'teams', done: 1, total: 3 });
    service.report(interaction, { stage: 'teams', done: 2, total: 3 });
    await vi.advanceTimersByTimeAsync(INTERVAL - 1);
    expect(replyProgress.update).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);

    expect(replyProgress.update.mock.calls).toEqual([
      [interaction, `${TOP}Teams: 0/3`],
      [interaction, `${TOP}Teams: 2/3`],
    ]);
  });

  it('sends at once when the interval has already passed', async () => {
    service.report(interaction, { stage: 'teams', done: 0, total: 3 });
    await vi.advanceTimersByTimeAsync(INTERVAL * 3);
    service.report(interaction, { stage: 'teams', done: 1, total: 3 });
    await vi.advanceTimersByTimeAsync(0);

    expect(replyProgress.update).toHaveBeenCalledTimes(2);
  });

  it('waits for one update to finish before sending the next', async () => {
    const {
      promise: firstUpdate,
      resolve: finishFirst,
    }: PromiseWithResolvers<void> = Promise.withResolvers();
    replyProgress.update.mockReturnValueOnce(firstUpdate);
    service.report(interaction, { stage: 'teams', done: 0, total: 2 });
    await vi.advanceTimersByTimeAsync(INTERVAL);
    service.report(interaction, { stage: 'teams', done: 1, total: 2 });
    await vi.advanceTimersByTimeAsync(0);
    expect(replyProgress.update).toHaveBeenCalledTimes(1);

    finishFirst();
    await vi.advanceTimersByTimeAsync(0);

    expect(replyProgress.update).toHaveBeenCalledTimes(2);
  });

  it('sends one follow-up with the latest state after a slow update', async () => {
    const {
      promise: firstUpdate,
      resolve: finishFirst,
    }: PromiseWithResolvers<void> = Promise.withResolvers();
    replyProgress.update.mockReturnValueOnce(firstUpdate);
    service.report(interaction, { stage: 'teams', done: 0, total: 9 });
    await vi.advanceTimersByTimeAsync(INTERVAL);
    service.report(interaction, { stage: 'teams', done: 1, total: 9 });
    await vi.advanceTimersByTimeAsync(INTERVAL);
    service.report(interaction, { stage: 'teams', done: 2, total: 9 });
    await vi.advanceTimersByTimeAsync(INTERVAL);

    finishFirst();
    await vi.advanceTimersByTimeAsync(INTERVAL * 5);

    expect(replyProgress.update.mock.calls).toEqual([
      [interaction, `${TOP}Teams: 0/9`],
      [interaction, `${TOP}Teams: 2/9`],
    ]);
  });

  it('waits out the interval from the start of the update before the follow-up', async () => {
    const {
      promise: firstUpdate,
      resolve: finishFirst,
    }: PromiseWithResolvers<void> = Promise.withResolvers();
    replyProgress.update.mockReturnValueOnce(firstUpdate);
    service.report(interaction, { stage: 'teams', done: 0, total: 9 });
    await vi.advanceTimersByTimeAsync(100);
    service.report(interaction, { stage: 'teams', done: 1, total: 9 });
    finishFirst();
    await vi.advanceTimersByTimeAsync(INTERVAL - 101);
    expect(replyProgress.update).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);

    expect(replyProgress.update).toHaveBeenCalledTimes(2);
  });

  it('settling during a slow update neither waits for nor sends a follow-up', async () => {
    const {
      promise: firstUpdate,
      resolve: finishFirst,
    }: PromiseWithResolvers<void> = Promise.withResolvers();
    replyProgress.update.mockReturnValueOnce(firstUpdate);
    service.report(interaction, { stage: 'teams', done: 0, total: 9 });
    await vi.advanceTimersByTimeAsync(INTERVAL);
    service.report(interaction, { stage: 'teams', done: 1, total: 9 });
    const settling = service.settle(interaction);

    finishFirst();
    await settling;
    await vi.advanceTimersByTimeAsync(INTERVAL * 5);

    expect(replyProgress.update).toHaveBeenCalledTimes(1);
  });

  it('settles only once the update underway has finished', async () => {
    const { promise: update, resolve: finish }: PromiseWithResolvers<void> =
      Promise.withResolvers();
    replyProgress.update.mockReturnValueOnce(update);
    service.report(interaction, { stage: 'teams', done: 0, total: 2 });
    let settled = false;
    const settling = service.settle(interaction).then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);

    finish();
    await settling;

    expect(settled).toBe(true);
  });

  it('drops an update still waiting for its turn once settled', async () => {
    service.report(interaction, { stage: 'teams', done: 0, total: 2 });
    service.report(interaction, { stage: 'teams', done: 1, total: 2 });
    await service.settle(interaction);
    await vi.advanceTimersByTimeAsync(INTERVAL * 2);

    expect(replyProgress.update).toHaveBeenCalledTimes(1);
  });

  it('logs a failed update as a warning and still settles', async () => {
    const error = new Error('Discord said no');
    replyProgress.update.mockRejectedValueOnce(error);
    service.report(interaction, { stage: 'teams', done: 0, total: 2 });

    await expect(service.settle(interaction)).resolves.toBeUndefined();

    expect(errorLog.logWarn).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to show the /importtp progress',
      error,
    );
  });

  it('ignores a report arriving after settle', async () => {
    service.report(interaction, { stage: 'teams', done: 0, total: 2 });
    await service.settle(interaction);
    replyProgress.update.mockClear();

    service.report(interaction, { stage: 'teams', done: 1, total: 2 });
    await vi.advanceTimersByTimeAsync(INTERVAL * 2);

    expect(replyProgress.update).not.toHaveBeenCalled();
  });

  it('settles at once when nothing was reported', async () => {
    await expect(service.settle(interaction)).resolves.toBeUndefined();

    expect(replyProgress.update).not.toHaveBeenCalled();
  });

  it('tracks each interaction on its own', async () => {
    const other = mock<ChatInputCommandInteraction>();
    service.report(interaction, { stage: 'teams', done: 0, total: 2 });
    service.report(other, { stage: 'matches', done: 0, total: 5 });
    await vi.advanceTimersByTimeAsync(0);

    expect(replyProgress.update.mock.calls).toEqual([
      [interaction, `${TOP}Teams: 0/2`],
      [other, `${TOP}Matches: 0/5`],
    ]);
  });
});

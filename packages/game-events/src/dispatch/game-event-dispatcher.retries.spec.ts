import { defined } from '@blood-bowl-tracker/test-support';
import { describe, expect, it } from 'vitest';

import {
  makeDispatcher,
  makeRow,
  makeSubscriber,
  okParse,
  positionAt,
} from './game-event-dispatcher.test-helpers';
import { MAX_HANDLER_ATTEMPTS } from './game-event-retry-state.service';

describe('GameEventDispatcherService handler failures', () => {
  async function failingHarness(outcome: 'retry' | 'give-up') {
    const sub = makeSubscriber('bounty-settlement');
    const h = await makeDispatcher([sub]);
    h.reader.next.mockResolvedValue(makeRow(12));
    h.parser.parse.mockReturnValue(okParse(12));
    const error = new Error('handler failed');
    sub.handle.mockRejectedValue(error);
    h.retries.recordFailure.mockReturnValue(outcome);
    return { sub, h, error };
  }

  it('warns, keeps the cursor and stops polling on retry', async () => {
    const { sub, h, error } = await failingHarness('retry');

    await h.service.pollAll();

    expect(sub.handle).toHaveBeenCalledTimes(1);
    expect(h.retries.recordFailure).toHaveBeenCalledWith(
      'bounty-settlement',
      12,
    );
    expect(h.errorLog.logWarn).toHaveBeenCalledWith(
      expect.anything(),
      'Subscriber bounty-settlement failed on game event 12; retrying',
      error,
    );
    expect(h.cursors.advance).not.toHaveBeenCalled();
    expect(h.retries.clear).not.toHaveBeenCalled();
    expect(h.giveUps.record).not.toHaveBeenCalled();
  });

  it('logs an error and advances the cursor when giving up', async () => {
    const { h, error } = await failingHarness('give-up');

    await h.service.pollAll();

    expect(h.errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      `Subscriber bounty-settlement gave up on game event 12 after ${MAX_HANDLER_ATTEMPTS} attempts`,
      error,
    );
    expect(h.cursors.advance).toHaveBeenCalledWith(
      h.tx,
      'bounty-settlement',
      positionAt(12),
    );
    expect(h.giveUps.record).toHaveBeenCalledWith(h.tx, {
      subscriber: 'bounty-settlement',
      eventId: 12,
      attempts: MAX_HANDLER_ATTEMPTS,
      error,
    });
    expect(h.giveUps.record.mock.invocationCallOrder[0]).toBeLessThan(
      defined(h.cursors.advance.mock.invocationCallOrder[0]),
    );
  });

  it('keeps the cursor still when recording the give-up fails', async () => {
    const { h } = await failingHarness('give-up');
    const failure = new Error('insert failed');
    h.giveUps.record.mockRejectedValue(failure);

    await h.service.pollAll();

    expect(h.cursors.advance).not.toHaveBeenCalled();
    expect(h.errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to poll game events for subscriber bounty-settlement',
      failure,
    );
  });

  it('records no give-up for an event the handler handled', async () => {
    const sub = makeSubscriber('bounty-settlement');
    const h = await makeDispatcher([sub]);
    h.reader.next
      .mockResolvedValueOnce(makeRow(12))
      .mockResolvedValue(undefined);
    h.parser.parse.mockReturnValue(okParse(12));
    sub.handle.mockResolvedValue(undefined);

    await h.service.pollAll();

    expect(h.giveUps.record).not.toHaveBeenCalled();
    expect(h.cursors.advance).toHaveBeenCalledWith(
      h.tx,
      'bounty-settlement',
      positionAt(12),
    );
  });
});

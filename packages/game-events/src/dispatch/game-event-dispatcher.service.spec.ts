import { describe, expect, it, vi } from 'vitest';

import { MAX_EVENTS_PER_POLL } from './game-event-dispatcher.service';
import {
  makeDispatcher,
  makeRow,
  makeSubscriber,
  okParse,
} from './game-event-dispatcher.test-helpers';

describe('GameEventDispatcherService', () => {
  it('does nothing when the lock is not acquired', async () => {
    const sub = makeSubscriber('a');
    const h = await makeDispatcher([sub]);
    h.locks.tryLock.mockResolvedValue(false);

    await h.service.pollAll();

    expect(h.locks.tryLock).toHaveBeenCalledWith(h.tx, 'a');
    expect(h.cursors.read).not.toHaveBeenCalled();
    expect(sub.handle).not.toHaveBeenCalled();
  });

  it('does nothing when there is no next event', async () => {
    const sub = makeSubscriber('a');
    const h = await makeDispatcher([sub]);
    h.reader.next.mockResolvedValue(undefined);

    await h.service.pollAll();

    expect(h.reader.next).toHaveBeenCalledWith(h.tx, {
      after: 0,
      eventTypes: ['era_ended'],
    });
    expect(sub.handle).not.toHaveBeenCalled();
    expect(h.cursors.advance).not.toHaveBeenCalled();
  });

  it('delivers events in order until none are left, then advances and clears', async () => {
    const sub = makeSubscriber('a');
    const h = await makeDispatcher([sub]);
    h.reader.next
      .mockResolvedValueOnce(makeRow(1))
      .mockResolvedValueOnce(makeRow(2))
      .mockResolvedValue(undefined);
    h.parser.parse.mockImplementation((row) => okParse(row.id));
    const order: string[] = [];
    sub.handle.mockImplementation((event) => {
      order.push(`handle${event.id}`);
      return Promise.resolve();
    });
    h.cursors.advance.mockImplementation((_tx, _name, id) => {
      order.push(`advance${id}`);
      return Promise.resolve();
    });

    await h.service.pollAll();

    expect(order).toEqual(['handle1', 'advance1', 'handle2', 'advance2']);
    expect(h.retries.clear).toHaveBeenCalledWith('a');
    expect(h.cursors.advance).toHaveBeenCalledWith(h.tx, 'a', 2);
  });

  it('delivers at most MAX_EVENTS_PER_POLL events per poll', async () => {
    const sub = makeSubscriber('a');
    const h = await makeDispatcher([sub]);
    h.reader.next.mockResolvedValue(makeRow(1));
    h.parser.parse.mockReturnValue(okParse(1));

    await h.service.pollAll();

    expect(sub.handle).toHaveBeenCalledTimes(MAX_EVENTS_PER_POLL);
    expect(MAX_EVENTS_PER_POLL).toBe(50);
  });

  it('skips an unparseable row through the poison service and advances', async () => {
    const sub = makeSubscriber('a');
    const h = await makeDispatcher([sub]);
    const row = makeRow(5);
    h.reader.next.mockResolvedValueOnce(row).mockResolvedValue(undefined);
    h.parser.parse.mockReturnValue({ ok: false, reason: 'bad' });

    await h.service.pollAll();

    expect(h.poison.handle).toHaveBeenCalledWith(h.tx, { row, reason: 'bad' });
    expect(h.cursors.advance).toHaveBeenCalledWith(h.tx, 'a', 5);
    expect(sub.handle).not.toHaveBeenCalled();
  });

  it('does not deliver or advance while the retry backoff says wait', async () => {
    const sub = makeSubscriber('a');
    const h = await makeDispatcher([sub]);
    h.reader.next.mockResolvedValue(makeRow(3));
    h.parser.parse.mockReturnValue(okParse(3));
    h.retries.shouldWait.mockReturnValue(true);

    await h.service.pollAll();

    expect(h.retries.shouldWait).toHaveBeenCalledWith('a', 3);
    expect(sub.handle).not.toHaveBeenCalled();
    expect(h.cursors.advance).not.toHaveBeenCalled();
  });

  it('delivers to another subscriber when one fails', async () => {
    const failing = makeSubscriber('failing');
    const healthy = makeSubscriber('healthy');
    const h = await makeDispatcher([failing, healthy]);
    h.cursors.read.mockImplementation((_tx, name) =>
      name === 'failing'
        ? Promise.reject(new Error('cursor read failed'))
        : Promise.resolve(0),
    );
    h.reader.next
      .mockResolvedValueOnce(makeRow(1))
      .mockResolvedValue(undefined);
    h.parser.parse.mockReturnValue(okParse(1));

    await h.service.pollAll();

    expect(healthy.handle).toHaveBeenCalledTimes(1);
    expect(h.cursors.advance).toHaveBeenCalledWith(h.tx, 'healthy', 1);
  });

  it('delivers to another subscriber when one handler throws', async () => {
    const failing = makeSubscriber('failing');
    const healthy = makeSubscriber('healthy');
    const h = await makeDispatcher([failing, healthy]);
    h.reader.next
      .mockResolvedValueOnce(makeRow(1))
      .mockResolvedValueOnce(makeRow(1))
      .mockResolvedValue(undefined);
    h.parser.parse.mockReturnValue(okParse(1));
    failing.handle.mockRejectedValue(new Error('handler failed'));
    h.retries.recordFailure.mockReturnValue('retry');

    await h.service.pollAll();

    expect(failing.handle).toHaveBeenCalledTimes(1);
    expect(healthy.handle).toHaveBeenCalledTimes(1);
    expect(h.cursors.advance).toHaveBeenCalledWith(h.tx, 'healthy', 1);
  });

  it('skips a busy subscriber on the next poll but still serves the others', async () => {
    const slow = makeSubscriber('slow');
    const fast = makeSubscriber('fast');
    const h = await makeDispatcher([slow, fast]);
    h.cursors.read.mockImplementation((_tx, name) =>
      Promise.resolve(name === 'slow' ? 0 : 10),
    );
    h.reader.next.mockImplementation((_tx, { after }) =>
      Promise.resolve(after === 10 ? makeRow(11) : makeRow(1)),
    );
    h.parser.parse.mockImplementation((row) => okParse(row.id));
    let release: () => void = () => undefined;
    slow.handle.mockReturnValue(
      new Promise<void>((resolve) => {
        release = resolve;
      }),
    );
    fast.handle.mockResolvedValue(undefined);

    const first = h.service.pollAll();
    await vi.waitFor(() => expect(slow.handle).toHaveBeenCalledTimes(1));
    const fastCallsAfterFirst = fast.handle.mock.calls.length;
    h.retries.shouldWait.mockClear();
    await h.service.pollAll();

    expect(slow.handle).toHaveBeenCalledTimes(1);
    expect(fast.handle.mock.calls.length).toBeGreaterThan(fastCallsAfterFirst);
    expect(h.retries.shouldWait).not.toHaveBeenCalledWith(
      'slow',
      expect.anything(),
    );

    release();
    await first;
  });

  it('polls a subscriber again once its previous poll failed', async () => {
    const sub = makeSubscriber('a');
    const h = await makeDispatcher([sub]);
    h.cursors.read
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValue(0);
    h.reader.next.mockResolvedValue(undefined);

    await h.service.pollAll();
    await h.service.pollAll();

    expect(h.reader.next).toHaveBeenCalledTimes(1);
  });

  it('logs a rejecting transaction and resolves', async () => {
    const sub = makeSubscriber('a');
    const h = await makeDispatcher([sub]);
    const error = new Error('boom');
    h.cursors.read.mockRejectedValue(error);

    await expect(h.service.pollAll()).resolves.toBeUndefined();

    expect(h.errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to poll game events for subscriber a',
      error,
    );
  });

  it('throws on duplicate subscriber names', async () => {
    await expect(
      makeDispatcher([makeSubscriber('x'), makeSubscriber('x')]),
    ).rejects.toThrow("Duplicate game event subscriber name 'x'");
  });

  it('throws on a subscriber with no event types', async () => {
    await expect(makeDispatcher([makeSubscriber('x', [])])).rejects.toThrow(
      "Game event subscriber 'x' lists no event types",
    );
  });
});

import { Injectable } from '@nestjs/common';

export const RETRY_BACKOFF_POLLS = [1, 4, 16] as const;
export const MAX_HANDLER_ATTEMPTS = RETRY_BACKOFF_POLLS.length + 1;

interface RetryState {
  eventId: number;
  failures: number;
  pollsToSkip: number;
}

/**
 * Each subscriber's retry and backoff on the event it is stuck on, counted in
 * polls so no clock is needed. Kept in memory: a restart retries the event
 * from scratch, which at-least-once delivery allows.
 */
@Injectable()
export class GameEventRetryStateService {
  private readonly states = new Map<string, RetryState>();

  shouldWait(subscriber: string, eventId: number): boolean {
    const state = this.states.get(subscriber);
    if (state?.eventId !== eventId || state.pollsToSkip === 0) {
      return false;
    }
    state.pollsToSkip -= 1;
    return true;
  }

  recordFailure(subscriber: string, eventId: number): 'retry' | 'give-up' {
    const previous = this.states.get(subscriber);
    const failures = previous?.eventId === eventId ? previous.failures + 1 : 1;
    if (failures >= MAX_HANDLER_ATTEMPTS) {
      this.states.delete(subscriber);
      return 'give-up';
    }
    this.states.set(subscriber, {
      eventId,
      failures,
      pollsToSkip: RETRY_BACKOFF_POLLS[failures - 1],
    });
    return 'retry';
  }

  clear(subscriber: string): void {
    this.states.delete(subscriber);
  }
}

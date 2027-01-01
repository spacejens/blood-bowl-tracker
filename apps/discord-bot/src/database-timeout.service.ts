import { Injectable } from '@nestjs/common';

/**
 * How long to wait for one database read before falling back, so that a slow
 * database gives the user a prompt answer. It does not keep a whole reply
 * within Discord's ~3 second window for a first answer, since a reply can need
 * several reads in a row: `DiscordClientService` defers a slow reply for that.
 */
export const DATABASE_TIMEOUT_MS = 2_000;

@Injectable()
export class DatabaseTimeoutService {
  /**
   * Resolves with the result of `work`, or with `fallback` if `work` does not
   * settle within `timeoutMs`. The timer is cleared once the race settles, and a
   * late rejection from `work` (after the timeout already won) is swallowed so it
   * does not surface as an unhandled rejection. A rejection that beats the
   * timeout still propagates to the caller.
   */
  async run<T>(
    work: Promise<T>,
    fallback: T,
    timeoutMs: number = DATABASE_TIMEOUT_MS,
  ): Promise<T> {
    work.catch(() => undefined);
    let timer!: ReturnType<typeof setTimeout>;
    const timeout = new Promise<T>((resolve) => {
      timer = setTimeout(() => {
        resolve(fallback);
      }, timeoutMs);
    });
    try {
      return await Promise.race([work, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Like {@link run}, for a caller with no fallback: rejects if `work` does not
   * settle within `timeoutMs`. Every value `work` resolves with is passed
   * through, `null` and `undefined` included.
   */
  async runOrThrow<T>(work: Promise<T>, timeoutMs?: number): Promise<T> {
    const timedOut = Symbol('timed out');
    const result = await this.run<T | typeof timedOut>(
      work,
      timedOut,
      timeoutMs,
    );
    if (result === timedOut) {
      throw new Error('Timed out reading the database');
    }
    return result;
  }
}

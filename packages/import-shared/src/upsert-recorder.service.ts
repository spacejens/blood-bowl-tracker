import type { ImportError } from '@blood-bowl-tracker/api-contract';
import { Injectable } from '@nestjs/common';

/** Options for {@link UpsertRecorderService.record}. */
export interface UpsertRecordOptions<T> {
  run: () => Promise<T>;
  /** What the call concerns, recorded as the ImportError's item on failure. */
  item: unknown;
  errors: ImportError[];
  buildErrorMessage: (error: unknown) => string;
}

/** Socket-level error codes Node reports for a connection that failed. */
const NETWORK_ERROR_CODES = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'ECONNABORTED',
  'ETIMEDOUT',
  'EPIPE',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
]);

/** How many links of an error's `cause` chain are inspected. */
const MAX_CAUSE_DEPTH = 5;

/**
 * Runs one upsert (or read) and turns a thrown error into one ImportError, so
 * one bad item never aborts the rest of an import. Used by packages/import's
 * ImportRunnerService and directly by packages/import-tp-live.
 * Constructor-free, pure exception classification, so specs may pass it as a
 * real provider.
 */
@Injectable()
export class UpsertRecorderService {
  /**
   * The call's own value, or undefined after recording its failure. A call
   * that never got the server's answer is recorded with kind `transport`;
   * any other failure, an HTTP error status included, carries no kind and so
   * counts as `data`.
   */
  async record<T>({
    run,
    item,
    errors,
    buildErrorMessage,
  }: UpsertRecordOptions<T>): Promise<T | undefined> {
    try {
      return await run();
    } catch (error) {
      const message = buildErrorMessage(error);
      errors.push(
        this.isTransportFailure(error)
          ? { item, message, kind: 'transport' }
          : { item, message },
      );
      return undefined;
    }
  }

  /** An Error's message, or anything else's string form. */
  messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  /**
   * True when the thrown error, or a link of its cause chain, is a transport
   * failure. The chain matters because oRPC wraps a response body the
   * connection cut off in an error of its own, with the socket error as its
   * cause.
   */
  private isTransportFailure(error: unknown): boolean {
    let link = error;
    for (let depth = 0; depth < MAX_CAUSE_DEPTH; depth++) {
      if (typeof link !== 'object' || link === null) {
        return false;
      }
      if (this.isTransportLink(link)) {
        return true;
      }
      link = (link as { cause?: unknown }).cause;
    }
    return false;
  }

  /**
   * undici's `TypeError: fetch failed` (what the api-client's resilient fetch
   * rethrows once its retries run out), a request timeout, or a socket-level
   * error code.
   */
  private isTransportLink(link: object): boolean {
    if (link instanceof TypeError && link.message === 'fetch failed') {
      return true;
    }
    const { name, code } = link as { name?: unknown; code?: unknown };
    if (name === 'TimeoutError') {
      return true;
    }
    return (
      typeof code === 'string' &&
      (NETWORK_ERROR_CODES.has(code) || code.startsWith('UND_ERR_'))
    );
  }
}

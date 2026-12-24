import {
  ApiUnreachableError,
  type ImportError,
} from '@blood-bowl-tracker/api-contract';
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

/**
 * HTTP statuses that mean the proxy in front of the API answered, not the
 * API itself: it was restarting or briefly gone. They mirror the statuses
 * packages/api-client's ResilientFetchService retries (import-shared cannot
 * depend on api-client), so one that reaches the recorder has outlasted
 * those retries, and a re-run is expected to import the record.
 */
const GATEWAY_STATUSES = new Set([502, 503, 504]);

/** How many links of an error's `cause` chain are inspected. */
const MAX_CAUSE_DEPTH = 5;

/**
 * Runs one upsert (or read) and turns a thrown error into one ImportError, so
 * one bad item never aborts the rest of an import. Used by packages/import's
 * ImportRunnerService and directly by packages/import-tp-server.
 * Constructor-free, pure exception classification, so specs may pass it as a
 * real provider.
 */
@Injectable()
export class UpsertRecorderService {
  /**
   * The call's own value, or undefined after recording its failure. A call
   * that never got the API's answer is recorded with kind `transport`: a
   * network- or socket-level failure, or a 502, 503 or 504 from the proxy in
   * front of the API that outlasted the retries. Any other failure, every
   * other HTTP error status included, carries no kind and so counts as
   * `data`. A transport failure's message is followed by what its
   * cause chain says (see `transportCauseSuffix`). An ApiUnreachableError is
   * rethrown, not recorded: the API being gone is not this item's failure, and
   * the run has to stop.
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
      this.rethrowIfApiUnreachable(error);
      errors.push(
        this.toImportError(error, { item, message: buildErrorMessage(error) }),
      );
      return undefined;
    }
  }

  /**
   * The ImportError for a caught failure, for `record` and for the catch
   * sites in packages/import that record a failure themselves: `message`
   * followed by what a transport failure's cause chain says (see `transportCauseSuffix`), and kind
   * `transport` for such a failure. End `message` with the failure's own
   * reason, so the causes read on from it. Call `rethrowIfApiUnreachable`
   * first: this method records whatever it is given.
   */
  toImportError(
    error: unknown,
    { item, message }: { item: unknown; message: string },
  ): ImportError {
    const fullMessage = message + this.transportCauseSuffix(error);
    return this.isTransportFailure(error)
      ? { item, message: fullMessage, kind: 'transport' }
      : { item, message: fullMessage };
  }

  /** An Error's message, or anything else's string form. */
  messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  /**
   * The ApiUnreachableError the thrown error is, or carries in its cause
   * chain; undefined when there is none. The chain matters because
   * packages/import's ImportRunnerService wraps a failed external-system
   * upsert in an Error of its own.
   */
  findApiUnreachable(error: unknown): ApiUnreachableError | undefined {
    let link = error;
    for (let depth = 0; depth < MAX_CAUSE_DEPTH; depth++) {
      if (link instanceof ApiUnreachableError) {
        return link;
      }
      if (typeof link !== 'object' || link === null) {
        return undefined;
      }
      link = (link as { cause?: unknown }).cause;
    }
    return undefined;
  }

  /**
   * Throws the ApiUnreachableError the error carries, if any. Every catch
   * site that turns a failure into an ImportError calls this first, so the
   * run stops instead of recording the API being gone against one item.
   */
  rethrowIfApiUnreachable(error: unknown): void {
    const unreachable = this.findApiUnreachable(error);
    if (unreachable !== undefined) {
      throw unreachable;
    }
  }

  /**
   * True when the thrown error, or a link of its cause chain, is a transport
   * failure. The chain matters because oRPC wraps a response body the
   * connection cut off in an error of its own, with the socket error as its
   * cause.
   */
  isTransportFailure(error: unknown): boolean {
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
   * What a transport failure's cause chain adds to the thrown error's own
   * message, as ` (caused by: <link>, caused by: <link>)`; empty for any
   * other failure, or one without an object cause. undici's `fetch failed`
   * says nothing about why the call failed: the socket error code and
   * message sit on its cause. An undici socket error also reports how many
   * bytes went each way before the connection closed, which shows whether
   * the connection was cut while the request was still being sent or while
   * the client was waiting for the answer.
   */
  transportCauseSuffix(error: unknown): string {
    if (!this.isTransportFailure(error)) {
      return '';
    }
    const links: string[] = [];
    let link = (error as { cause?: unknown }).cause;
    for (
      let depth = 1;
      depth < MAX_CAUSE_DEPTH && typeof link === 'object' && link !== null;
      depth++
    ) {
      links.push(`caused by: ${this.describeCause(link)}`);
      link = (link as { cause?: unknown }).cause;
    }
    return links.length === 0 ? '' : ` (${links.join(', ')})`;
  }

  /** One cause link as `<code>: <message>`, plus its socket's byte counts. */
  private describeCause(link: object): string {
    const { code, message, socket } = link as {
      code?: unknown;
      message?: unknown;
      socket?: unknown;
    };
    const parts = [code, message].filter(
      (part): part is string => typeof part === 'string' && part !== '',
    );
    const text =
      parts.length > 0
        ? parts.join(': ')
        : Object.prototype.toString.call(link);
    return text + this.socketBytes(socket);
  }

  /** ` [<written> bytes written, <read> read]`, when the socket reports both. */
  private socketBytes(socket: unknown): string {
    if (typeof socket !== 'object' || socket === null) {
      return '';
    }
    const { bytesWritten, bytesRead } = socket as {
      bytesWritten?: unknown;
      bytesRead?: unknown;
    };
    return typeof bytesWritten === 'number' && typeof bytesRead === 'number'
      ? ` [${bytesWritten} bytes written, ${bytesRead} read]`
      : '';
  }

  /**
   * undici's `TypeError: fetch failed` (what the api-client's resilient fetch
   * rethrows once its retries run out), a request timeout, a socket-level
   * error code, or a gateway status (502, 503, 504) that every one of the
   * api-client's retries got. Any other HTTP status is a settled answer from
   * the API and is not transport.
   */
  private isTransportLink(link: object): boolean {
    if (link instanceof TypeError && link.message === 'fetch failed') {
      return true;
    }
    const { name, code, status } = link as {
      name?: unknown;
      code?: unknown;
      status?: unknown;
    };
    if (name === 'TimeoutError') {
      return true;
    }
    if (typeof status === 'number' && GATEWAY_STATUSES.has(status)) {
      return true;
    }
    return (
      typeof code === 'string' &&
      (NETWORK_ERROR_CODES.has(code) || code.startsWith('UND_ERR_'))
    );
  }
}

import { Injectable } from '@nestjs/common';

import { TpGateService } from './tp-gate.service';
import {
  TP_POW_CHALLENGE_HEADER,
  TP_POW_COOKIE,
  TP_POW_RETRY_HEADER,
  TpPowChallengeService,
} from './tp-pow-challenge.service';

/** Options for one request made through a {@link TpFetchSession}. */
export interface TpFetchOptions {
  /**
   * The TP frontend page URL this request belongs to, sent as `referer`.
   * Left out of the request when not given.
   */
  referer?: string;
  /** HTTP method. Defaults to `GET`. */
  method?: string;
  /** Request body, for a method that takes one. */
  body?: string;
}

/**
 * One logical visit to TP — e.g. one whole tournament download. Its requests
 * share a cookie jar that no other session sees. Pacing (by page load, told
 * apart by `referer`), the block back-off and 429 pauses are not per session:
 * every request of every session passes through the process's one
 * `TpGateService`. Callers make one request at a time on a session: the
 * cookie jar is only meaningful in sequence, so concurrent calls on the same
 * session (e.g. via `Promise.all`) are not supported.
 */
export interface TpFetchSession {
  /**
   * Requests `url` and returns its body parsed as JSON. Throws
   * `TpBlockedError` when TP answers 403 and the answer carries no
   * proof-of-work challenge, or the challenge is still refused after solving
   * it twice, and — without contacting TP — for every request until that
   * block's back-off ends. When TP answers 429, waits out the gate's pause
   * and repeats the request; throws `TpRateLimitedError` (a `TpBlockedError`)
   * when TP answered it 429 six times in a row. Throws a plain `Error` when
   * the response is any other non-2xx status, the body is not valid JSON, or
   * the request does not complete within {@link REQUEST_TIMEOUT_MS}; never
   * retries otherwise.
   */
  fetch(url: string, options?: TpFetchOptions): Promise<unknown>;
}

/** Mutable state private to the one session it was created for. */
interface TpSessionState {
  cookies: Map<string, string>;
}

/**
 * The browser-like header set TP accepts plain-HTTP requests with (see
 * docs/download-tp/index.md, "Plain-HTTP fetching"). Found sufficient as a
 * whole, but not individually isolated as necessary, so none is dropped.
 */
const BROWSER_HEADERS: Readonly<Record<string, string>> = {
  accept: 'application/json, text/plain, */*',
  'accept-language': 'en',
  'content-type': 'application/json',
  priority: 'u=1, i',
  'sec-fetch-dest': 'empty',
  'sec-fetch-mode': 'cors',
  'sec-fetch-site': 'same-origin',
  'x-requested-with': 'XMLHttpRequest',
  'user-agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/160.0.0.0 Safari/537.36',
};

/** A request that hasn't completed within this long is aborted, not retried. */
const REQUEST_TIMEOUT_MS = 30_000;

/**
 * How many times a request is repeated after solving a proof-of-work
 * challenge, as TP's frontend does: the second repeat answers the new
 * challenge of the second refusal with a fresh proof.
 */
const MAX_POW_RETRIES = 2;

/**
 * Makes requests to TP's API that TP accepts from a non-browser client,
 * each through the process-wide `TpGateService` (queueing, pacing, block
 * back-off, 429 pauses). All request logic lives here; a session is only
 * the per-visit cookie state this service's methods run against.
 */
@Injectable()
export class TpFetcherService {
  constructor(
    private readonly gate: TpGateService,
    private readonly powChallenge: TpPowChallengeService,
  ) {}

  /** Starts one logical visit, with its own empty cookie jar. */
  createSession(): TpFetchSession {
    const state: TpSessionState = { cookies: new Map<string, string>() };
    return {
      fetch: (url, options) => this.fetchInSession(state, url, options),
    };
  }

  private fetchInSession(
    state: TpSessionState,
    url: string,
    options: TpFetchOptions = {},
  ): Promise<unknown> {
    return this.gate.run(async () => {
      for (let retry = 0; ; retry++) {
        const response = await this.send({ state, url, options, retry });
        if (response.status === 403 && retry < MAX_POW_RETRIES) {
          if (await this.solveChallenge(state, response)) {
            continue;
          }
        }
        return this.handleResponse(url, response);
      }
    }, options.referer);
  }

  private async send({
    state,
    url,
    options,
    retry,
  }: {
    state: TpSessionState;
    url: string;
    options: TpFetchOptions;
    retry: number;
  }): Promise<Response> {
    const headers = this.buildHeaders(state, options.referer);
    if (retry > 0) {
      headers[TP_POW_RETRY_HEADER] = String(retry);
    }
    const response = await globalThis.fetch(url, {
      method: options.method ?? 'GET',
      headers,
      ...(options.body !== undefined && { body: options.body }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    this.absorbCookies(state, response.headers.getSetCookie());
    return response;
  }

  /**
   * Solves the proof-of-work challenge a 403 carries and stores the proof as
   * the session's `tp-pow` cookie, replacing any earlier proof. Returns
   * whether there was a challenge to solve, i.e. whether to repeat the request.
   */
  private async solveChallenge(
    state: TpSessionState,
    response: Response,
  ): Promise<boolean> {
    const challenge = this.powChallenge.parse(
      response.headers.get(TP_POW_CHALLENGE_HEADER),
    );
    if (challenge === undefined) {
      return false;
    }
    // Best effort: failing to release the discarded body must not stop the
    // challenge from being answered.
    await response.body?.cancel().catch(() => undefined);
    const proof = await this.powChallenge.solve(challenge);
    if (proof === undefined) {
      return false;
    }
    state.cookies.set(TP_POW_COOKIE, proof);
    return true;
  }

  private async handleResponse(
    url: string,
    response: Response,
  ): Promise<unknown> {
    if (response.status === 403) {
      throw this.gate.block();
    }
    if (response.status === 429) {
      // Best effort, as for a challenge: the body is discarded either way.
      await response.body?.cancel().catch(() => undefined);
      throw this.gate.rateLimited(response.headers.get('retry-after'));
    }
    if (!response.ok) {
      throw new Error(
        `TP request to ${url} failed with status ${response.status}`,
      );
    }
    this.gate.succeeded();
    return this.parseJson(url, await response.text());
  }

  private buildHeaders(
    state: TpSessionState,
    referer: string | undefined,
  ): Record<string, string> {
    const headers: Record<string, string> = { ...BROWSER_HEADERS };
    if (referer !== undefined) {
      headers.referer = referer;
    }
    if (state.cookies.size > 0) {
      headers.cookie = [...state.cookies]
        .map(([name, value]) => `${name}=${value}`)
        .join('; ');
    }
    return headers;
  }

  /**
   * Stores each `Set-Cookie` header's name=value pair, a later value
   * replacing an earlier one of the same name. Attributes (domain, path,
   * expiry) are ignored: a session only ever talks to TP, for one visit.
   */
  private absorbCookies(state: TpSessionState, setCookies: string[]): void {
    for (const setCookie of setCookies) {
      const end = setCookie.indexOf(';');
      const pair = end < 0 ? setCookie : setCookie.slice(0, end);
      const separator = pair.indexOf('=');
      if (separator <= 0) {
        continue;
      }
      state.cookies.set(
        pair.slice(0, separator).trim(),
        pair.slice(separator + 1).trim(),
      );
    }
  }

  private parseJson(url: string, body: string): unknown {
    try {
      return JSON.parse(body) as unknown;
    } catch {
      throw new Error(
        `TP request to ${url} returned a body that is not valid JSON`,
      );
    }
  }
}

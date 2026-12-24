# scrape-tp

`packages/scrape-tp` is the one place this repo's code makes HTTP requests to
TP. It sends plain-HTTP requests to TP's API that TP accepts as coming from a
browser, and keeps each logical visit's requests paced and cookie-consistent.
`tools/download-tp` uses it, and so does `packages/import-tp-server`, the live
team and match import the discord-bot's on-demand TP import builds on.

## Why it exists

TP rejects requests that do not look like they come from its own frontend.
`tools/download-tp` originally drove a real Chrome through puppeteer to get
past that, but an investigation found that a set of browser-like headers is
enough on its own (see
[download-tp's Plain-HTTP fetching](../download-tp/index.md#plain-http-fetching)).
Keeping that knowledge in one shared package means a second consumer cannot
drift out of sync with the first — and neither needs a browser, which is too
heavy to bundle into the discord-bot's server environment.

## Scope

Fetching only. The package knows how to make a request TP accepts and nothing
about TP's URLs: it reads no config file, holds no frontend or API base URL,
and has no mapping from frontend pages to API endpoints. Callers pass full
absolute URLs, and the referer that belongs to each request; both consumers
build these as a `TpRequest` from [tp-paths](../tp-paths/index.md). It
depends on no other workspace package. A change to how requests look reaches
`tools/download-tp` and `packages/import-tp-server` (and through it
`apps/discord-bot`'s `/importtp`) together.

## Using it

Import `ScrapeTpModule` into the consuming module and inject
`TpFetcherService`:

```ts
const session = tpFetcherService.createSession();
const tournament = await session.fetch(
  'https://tourplay.net/api/tournament/some-league',
  { referer: 'https://tourplay.net/en/blood-bowl/some-league/news' },
);
```

- `createSession()` starts one logical visit — a whole tournament download,
  say, or one on-demand fetch of an entity. Create one per visit, not one per
  request: cookies only carry across requests in the same session. Pacing,
  the block back-off and 429 pauses are shared by every session in the
  process. Make one request at a time on a session — the cookie jar is only
  meaningful in sequence, so concurrent calls on the same session (e.g. via
  `Promise.all`) are not supported.
- `session.fetch(url, options?)` makes one request and returns its body
  parsed as JSON, typed `unknown` for the caller to narrow. Options:
  `referer` (the TP frontend page URL the request belongs to — pass it on
  every request: pacing tells page loads apart by it), `method` (default
  `GET`) and `body`.
- `TpBlockedError` (exported) is what `fetch` throws while TP is blocking
  requests; its `retryAt` says when a request is next sent to TP.
- `TpRateLimitedError` (exported) is a `TpBlockedError` that `fetch` throws
  when TP answered the same request 429 six times in a row (see
  [What a request does](#what-a-request-does)); a caller that handles a
  block handles it the same way. `httpStatus` on either error says which
  status TP answered: 403 or 429.

## What a request does

- **Headers.** Every request carries the same browser-like header set:
  `accept`, `accept-language`, `content-type`, `priority`, `sec-fetch-dest`,
  `sec-fetch-mode`, `sec-fetch-site`, `x-requested-with` and a Chrome macOS
  `user-agent`, plus the caller's `referer`. The values are in
  `packages/scrape-tp/src/tp-fetcher.service.ts`.
- **Cookies.** Each `Set-Cookie` a response sends is stored in the session
  by name — a later value replaces an earlier one — and sent back as a
  `Cookie` header on the session's later requests. Cookie attributes
  (domain, path, expiry) are ignored: a session only ever talks to TP, and
  only lives for one visit.
- **Pacing.** Every request, from any session, passes through one
  process-wide gate (`TpGateService`, a singleton in `ScrapeTpModule`). It
  runs requests one at a time in the order they arrive. Pacing follows page
  loads, told apart by `referer`: a request with the same referer as the
  request before it (another API call of the same page load) runs at once,
  while one with a different referer, or none, starts a new page load and
  waits until a random 5–12 seconds have passed since the previous request
  completed, whichever session made it. Time already spent in between
  counts. Only the first request the process makes is not delayed. Imports
  running side by side — a feed import and an `/importtp`, say — so never
  burst TP in parallel.
- **Proof of work.** See [Proof-of-work challenge](#proof-of-work-challenge):
  a 403 carrying a challenge is solved and the request repeated, inside the
  same turn at the gate, before anything counts as a block.
- **Blocks.** TP answers a client it is blocking with 403 and a body of
  `Access denied.`. Any 403 that is not solved away counts as a block — the
  body is not inspected. Such a 403 throws `TpBlockedError` and starts a
  back-off: until its `retryAt`, every request from any session fails at
  once with a `TpBlockedError`, without contacting TP. The error's
  `answeredByTp` tells the two apart: true for the 403 TP sent, false for
  a request refused during the back-off. The back-off is 5 minutes after a
  first 403, 15 minutes after a second in a row, and 1 hour after each
  further one; any 2xx response resets it.
  Each 403 that counts as a block is logged as a warning with its status and
  when TP may next be tried; the requests refused during the back-off are not.
- **Rate limiting.** TP answers a client that sends too much with 429 Too
  Many Requests. A 429 pauses every request from every session: nothing is
  sent to TP until the pause ends, and nothing throws meanwhile. The pause
  lasts as long as the response's `Retry-After` says, at most 30 minutes.
  Only two forms are read: a whole number of seconds, or an HTTP date in
  the IMF-fixdate form, such as `Wed, 21 Oct 2026 07:28:00 GMT`; anything
  else counts as no usable `Retry-After`. Without one it is 1 minute
  after a first 429 in a row, then 2, 5 and 10 minutes for each further
  one. After the pause the same request is sent again in its own turn,
  without the page-load gap. A request TP answers 429 six times in a row is
  given up with `TpRateLimitedError`, whose `retryAt` is when that last
  pause ends; requests queued behind it wait out the pause. Any 2xx
  response resets the count. A 429 is not a block: it neither starts nor
  extends the 403 back-off. Each pause is logged as a warning with its
  length.
- **Failure.** Any other non-2xx response throws, naming the URL and status;
  a 2xx body that is not valid JSON throws too; a request that takes longer
  than 30 seconds is aborted and throws rather than hanging. Apart from the
  proof-of-work repeat and 429 pauses, nothing is retried here: a caller
  that wants to try again after a block or a given-up 429 waits until
  `retryAt` itself. Whether a failure aborts the caller's work is the
  caller's decision.

## Proof-of-work challenge

TP's API answers a request it has no valid proof for with 403 `Access
denied.` and an `X-TP-PoW-Challenge` header. `TpPowChallengeService` reads
it the way TP's frontend JavaScript does: the header value is unscrambled
(alphabet rotation on the reversed string, base64, byte de-interleaving, XOR
with a fixed key) into `v1.<nonce>.<expires>.<difficulty>.<proofTtlMinutes>.<signature>`.
The proof is the first hex counter for which the SHA-256 hex digest of
`nonce + counter` starts with `difficulty` zeros (difficulty above 6 is
refused, as TP's frontend does). `TpFetcherService` stores
`nonce.expires.difficulty.counter.signature` as the session's `tp-pow` cookie
and repeats the request with `x-tp-pow-retry: 1`. If that is refused with a
new challenge too, it solves again from a cleared proof and retries once more
(`x-tp-pow-retry: 2`); a third 403, or a 403 without a readable challenge,
is a block, as is a challenge that expires before a proof is found. The proof is valid for `proofTtlMinutes` (10 at the time of
writing), so later requests in a session carry the cookie and meet no
challenge. At difficulty 4 solving takes a few tens of milliseconds.

TP's operators have been asked and gave no objections to clients solving the challenge.
Load should stay at the level of a person browsing. Do not work around the pacing,
and do not make repeat visits for data already fetched.

## Development

```bash
pnpm --filter @blood-bowl-tracker/scrape-tp run test        # unit tests with coverage
pnpm --filter @blood-bowl-tracker/scrape-tp run test:watch  # unit tests in watch mode
pnpm --filter @blood-bowl-tracker/scrape-tp run verify      # build + lint + typecheck + format + test
```

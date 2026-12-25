# download-tp

`tools/download-tp` fetches TP's API over plain HTTP and records the responses
as local JSON files, for later import by `tools/import-tp`. It is a one-time
operation per historical season, run locally by a developer — it is never
deployed. `tools/import-tp` can only import what was recorded, so narrowing
the download changes what is importable at all; some recorded responses (the
news, classifications, honours and statistics pages) are download-only and
are not imported.

## What it does

For each configured tournament it requests, in one continuous session, the
same API endpoints TP's own frontend requests for the tournament's pages
(news, scores, classifications, honours, statistics, players, awards), plus
every match and every participant roster those responses list. Where TP
paginates by phase, round or category (phases, classifications per phase,
inscriptions per category) it requests every phase, round and category
directly, each at that endpoint's first page — matching what the tool always
fetched. See
[Plain-HTTP fetching](#plain-http-fetching) for how requests are made and
which endpoints each page maps to.

Downloaded files land in `tools/download-tp/data/<tournament>/`, one folder per
configured tournament, which is gitignored. That layout matches
`tools/import-tp/data/<era>/<competition>/` one level down, so importing a
downloaded tournament is a plain folder copy into the right era directory.

It also downloads TP's canonical official team list — races, positions and
star players with their characteristics — once per configured rules set, into
`tools/download-tp/data/teams/<rulesSet>/`, a sibling of the per-tournament
folders. That list is independent of any played league, so it is the source
`tools/import-tp` uses for races, positions and star players.

## Configuration

Copy the template and edit it:

```bash
cp tools/download-tp/download-tp-config.example.json5 tools/download-tp/download-tp-config.json5
```

| Key                          | Meaning                                                                                               |
| ---------------------------- | ----------------------------------------------------------------------------------------------------- |
| `connection.frontendBaseUrl` | Base URL of the TP frontend, including a trailing slash (required)                                    |
| `connection.backendBaseUrl`  | Base URL of the TP API, including a trailing slash — every request goes to a path under it (required) |
| `download.tournaments`       | Tournament names to download, as they appear in the frontend path (required; may be empty)            |
| `download.rulesSets`         | Rules sets to download TP's official team list for (required; may be empty)                           |

`download-tp-config.json5` is git-ignored; only the `.example` template is
committed. It is looked up at `download-tp-config.json5` in the working
directory, which is `tools/download-tp/` when the tool is run as documented
below.

## Running it

Build and run from the tool's directory:

```bash
pnpm --filter @blood-bowl-tracker/download-tp run build
pnpm --filter @blood-bowl-tracker/download-tp run start
```

No browser is needed.

The official team list download runs first (see "What it does" above). It
reads `download.rulesSets` up front. When that list is empty it does nothing
and reads no URL; otherwise it reads `connection.frontendBaseUrl` before
creating its session and `connection.backendBaseUrl` when it builds the first
request — so a missing or incomplete value for any of those fails fast, with a
message naming the key to set, before any request is sent. `download.tournaments`
is only read afterward, to decide whether to also run `downloadAllLeagues()` —
so a missing or incomplete value there is only caught once the official-teams
download has already run. With both lists empty, neither URL is read and a
missing one goes unnoticed.

The download stops at the first request TP refuses with 403 "Access denied"
that the proof-of-work retry does not get past, or that TP still answers with
429 Too Many Requests after `scrape-tp` has paused and retried it five times —
printing when TP may next be tried and exiting with status 1. A 429 on its own
does not stop the download: every request waits out the pause and the run
carries on (see [scrape-tp](../scrape-tp/index.md#what-a-request-does)). There
is no further retry: run it again after that time. Files written before the
stop are kept.

The tool runs on [cli-shared](../cli-shared/index.md)'s `runApp`. It prints
Nest's warnings and errors only, so a run says when it is waiting out a 429, or
when TP blocks it. Any other failure prints `Download failed:` with the error
and exits with status 1. A successful run exits with status 0; apart from
warnings, it prints only the directories and files it writes.

## Plain-HTTP fetching

Every request goes through `packages/scrape-tp` (see
[docs/scrape-tp/index.md](../scrape-tp/index.md)): Node's built-in `fetch()`
with a browser-like header set, no browser involved. `download-tp` originally
drove a real Chrome through puppeteer; an investigation on 2026-09-23 found
that TP's API accepts plain HTTP provided each request sends this header set,
sufficient though not individually isolated as necessary:

- `accept: application/json, text/plain, */*`
- `accept-language: en`
- `content-type: application/json`
- `priority: u=1, i`
- `sec-fetch-dest: empty`, `sec-fetch-mode: cors`, `sec-fetch-site: same-origin`
- `x-requested-with: XMLHttpRequest`
- `referer`: the frontend page URL the request belongs to
- `user-agent`: a Chrome macOS string (the current value is in
  `packages/scrape-tp/src/tp-fetcher.service.ts`)

A request with the `User-Agent` alone was rejected with a 403 response, no
`content-type` or `server` header, and a body of `Access denied.`.

The investigation validated this first against a tournament's honours page,
then against every request a full download of a small finished league
competition makes (38 requests: tournament pages, every fixtures round, every
match and every participant roster). Every request that also had a browser
capture to compare against (16 of the 38) returned identical JSON; the rest
(fixture rounds other than the current one, matches, rosters) returned 2xx
JSON whose match and roster counts matched an existing reference download
exactly. The switch to plain HTTP was then checked end to end: a full download
of that competition and all three official team lists produced output
byte-identical to the puppeteer-based tool's.

Each tournament's download uses one `scrape-tp` session, and the whole
official-team download (every configured rules set) shares one session too —
switching rules sets the way a user would switch tabs on the same page — so
cookies carry across a download the way they would across one visit in a
browser. Pacing (a page load's API calls back to back, and a random 5–12
second gap before each new page load) is shared by every session in the
process. The 2026-09-23 investigation needed neither — 38 requests ran
back-to-back with none rejected — but live imports were later refused with
403 `Access denied.`, so pacing also keeps independent imports from bursting
TP together, a 403 pauses all TP traffic for a growing back-off, and a 429
pauses it for as long as TP's `Retry-After` asks, capped at 30 minutes, or,
when TP gives no usable `Retry-After`, for 1, 2, 5 and then 10 minutes as
429s keep coming (see
[scrape-tp](../scrape-tp/index.md#what-a-request-does)).

Plain HTTP cannot click through pages or observe what a page requests, so
`download-tp` requests each page's endpoints directly. Paths are relative to
`connection.backendBaseUrl`; `<slug>` is the tournament name from
`download.tournaments`; phase and category ids come from the
`tournament/<slug>` response's `categories`:

| Frontend page (sent as referer) | API requests                                                                                                                     |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `<slug>/news`                   | `tournament/<slug>`, `tournament/<slug>/news`                                                                                    |
| `<slug>/scores`                 | `tournament/<slug>/phases?page=0&pageSize=50&phaseId=<id>&type=COACH` per phase, plus `&round=<n>` per non-current round         |
| `<slug>/match/<id>`             | `match/<id>` for every match in those responses                                                                                  |
| `<slug>/classifications`        | `tournament/<slug>/clasifications?page=0&pageSize=75&phaseId=<id>&type=COACH` per phase (TP's own spelling)                      |
| `<slug>/honours`                | `tournament/<slug>/team-stats`; `tournament/<slug>/lineup-stats` (Player toggle); `tournament/<slug>/coach-stats` (Coach toggle) |
| `<slug>/statistics`             | `tournament/<slug>/statistics`                                                                                                   |
| `<slug>/players`                | `inscriptions/<slug>/category/<id>/inscriptions?page=0&pageSize=75` per category                                                 |
| `roster/<id>`                   | `rosters/<id>` for every roster in those responses                                                                               |
| `<slug>/awards`                 | `awards/<slug>/awards`                                                                                                           |
| `teams`                         | `rosters/masters?ruleSet=<id>` per configured rules set                                                                          |

API requests sharing a frontend page as referer are sent back to back, as
one page load, including ones a browser would only make on separate clicks:
the scores page's rounds, the official teams' rules sets, the players page's
categories and the honours page's toggles.

The mapping was captured once from a real browser session. If TP's frontend
changes which endpoints a page calls, update [`packages/tp-paths`](../tp-paths/index.md) to match:
every path, and the page each request is sent from as its referer, lives
there, in `TpTournamentPathsService` (the tournament and all of its pages, including inscriptions, awards and the download-only news,
classifications, honours and statistics paths), `TpRosterPathsService`,
`TpMatchPathsService` and `TpOfficialTeamsPathsService`. Most are shared with
the live team and match imports (see
[docs/import-tp-server/index.md](../import-tp-server/index.md)).

Every response is written to a file named after its API path with `/`
replaced by `_` and `.json` appended — e.g. `tournament/<slug>/news` becomes
`tournament_<slug>_news.json` — which is the layout `tools/import-tp` reads. The official-team-list folder and
the file extension are the constants of
[`packages/read-tp-files`](../read-tp-files/index.md), so the writer and its
readers agree.

### The proof-of-work challenge

From late September 2026 TP's API answers a client it has not seen a proof
from with 403 `Access denied.` — whatever headers it sends — plus an
`X-TP-PoW-Challenge` response header. Its frontend solves the challenge in
the browser and repeats the request, and so does `scrape-tp`: see
[scrape-tp's proof-of-work section](../scrape-tp/index.md#proof-of-work-challenge).
TP's operators have been asked and gave no objection to clients doing this.
The load should stay at the level of a person browsing: about one page load
every 5–12 seconds. That is what the gate's pacing is for.

### Visiting each page once

Within one run, no TP page (API path) that was fetched successfully is
requested again. (The repeat of a request that `scrape-tp` makes after solving
a proof-of-work challenge, described above, is not a second visit.)

- Configured tournaments and rules sets listed more than once are downloaded
  once, and a phase or category listed more than once in a tournament is
  crawled once.
- The run remembers which API paths it has fetched successfully, and the
  folders holding each one's file; it keeps no response bodies. A match or
  roster met again — a roster listed in several categories, or in several
  configured tournaments — is not requested again. If its file is not yet in
  the current folder, the already-saved file is copied there; otherwise
  nothing is written. A rules-set name differing from another only by case
  gets the other's team-list file copied the same way.
- A failed request is not remembered, and writes nothing.

So every folder holds exactly the files it would if each page were requested
for it.

## Development

```bash
pnpm --filter @blood-bowl-tracker/download-tp run test        # unit tests with coverage
pnpm --filter @blood-bowl-tracker/download-tp run test:watch  # unit tests in watch mode
pnpm --filter @blood-bowl-tracker/download-tp run verify      # build + lint + typecheck + format + test
```

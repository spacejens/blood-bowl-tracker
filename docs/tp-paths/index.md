# tp-paths

`packages/tp-paths` holds every TP path this repo requests, as TP's own
frontend requests them, and the reverse: deciding which kind of TP page a URL
points to. [download-tp](../download-tp/index.md),
[import-tp-server](../import-tp-server/index.md) and `apps/discord-bot` all depend
on it.

## Building requests

- It covers the roster, tournament (including the news, classifications,
  honours and statistics pages only `tools/download-tp` fetches), match and
  official-teams paths, plus the rules-set id map the official team list uses.
- Each path service builds a `TpRequest` — the API path, the full API URL and
  the full referer page URL — from the caller's `TpBaseUrls`, so no consumer
  pairs an API path with its page or prefixes a base URL itself.
- The request is then made through [scrape-tp](../scrape-tp/index.md), which
  deliberately knows no TP URLs.

## Classifying a URL

`TpPageClassifierService` classifies a TP frontend URL as a competition,
competition scores, match, roster or official-teams page (or unknown), with
the ids the matching `packages/import-tp-server` entry point needs. A roster or
match id in a URL is either a positive integer (older TP data) or a
lower-case UUID (newer), which TP writes with or without hyphens; any other
shape is not recognised. The id is returned as a string, a UUID always
hyphenated, so both spellings of a URL import the same records. Every
on-demand consumer makes the same determination with it: `apps/discord-bot`
classifies a pasted URL for `/importtp` and a notification's link for the
[TP feed](../discord-bot/tp-feed.md).

## Page URLs

The roster, tournament and match path services also build the full URL of a
page to link to, given the frontend base URL:

- a roster page only for a UUID roster id (TP does not open one by a numeric
  id)
- a tournament page only for its slug (not its numeric id)
- a match page only for a UUID match id under a tournament slug (whether TP
  opens one by a numeric id is not known)

`apps/discord-bot`'s "Show in TP" links use them.

## Pure and dependency-free

It is pure path building and matching with no I/O, and the frontend base URL
is a parameter, not config. It depends on no other workspace package, so the
client-only `tools/download-tp` and the server-side `packages/import-tp-server`
can both depend on it without either gaining the other's dependencies — one
of the deliberate two-sided packages at the
[client/server boundary](../architecture.md#clientserver-boundary).

## Development

```bash
pnpm --filter @blood-bowl-tracker/tp-paths run test    # unit tests with coverage
pnpm --filter @blood-bowl-tracker/tp-paths run verify  # build + lint + typecheck + format + test
```

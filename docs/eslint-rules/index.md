# eslint-rules

`tools/eslint-rules` holds the custom ESLint rules shared across the repo,
imported directly by the root `eslint.config.ts` under the `local/` prefix.

## Rules

- **`local/max-function-params`** — functions and methods take at most three
  parameters; constructors are exempt. See `CLAUDE.md`'s "Function parameter
  limit".
- **`local/no-direct-service-instantiation`** — spec files, e2e specs and
  `*.test-helpers.ts` modules may not `new` a class with an injectable naming
  suffix (`*Service`, `*Parser`, `*Processor`, `*Reader`, `*Middleware`); they
  build it through `Test.createTestingModule`. See `CLAUDE.md`'s "Testing services".
- **`local/no-raw-matches-table`** — production code may read the `matches`
  table (`.from(matches)`, a join on it, or `matches` passed to another call)
  only in a function that also calls `isPlayed(matches)`, `isUpcoming(matches)`
  or `isUnplayed(matches)` from `@blood-bowl-tracker/db`, so every function that reads it states whether it
  means played or not yet played matches. The one exemption is the upsert write in
  `MatchesService`, marked with an `eslint-disable-next-line` comment. The check
  is per function, not per query, so one filter covers every read in the same
  function. It does not see reads of `matchTeams` alone, raw `sql` text that
  mentions matches, or `matches` obtained by destructuring
  (`const { matches } = schema`). See
  [db](../db/index.md#played-and-upcoming-matches).
- **`local/no-test-helper-imports`** — production code may not import a
  `*.test-helpers.ts` module or
  [`@blood-bowl-tracker/test-support`](../test-support/index.md).

## Development

```bash
pnpm --filter @blood-bowl-tracker/eslint-rules run test    # unit tests with coverage
pnpm --filter @blood-bowl-tracker/eslint-rules run verify  # build + lint + typecheck + format + test
```

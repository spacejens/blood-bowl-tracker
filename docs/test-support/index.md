# test-support

`packages/test-support` holds small test-only helpers that specs in many
workspaces need. Production code never imports it, which the
[`local/no-test-helper-imports`](../eslint-rules/index.md) lint rule enforces.

## What it owns

`defined(value)` returns the value, or throws when it is `undefined`. The
compiler treats every array element, mock call and record entry as possibly
missing (`noUncheckedIndexedAccess`), and tests read those constantly:

- Use `?.` where the expectation still fails on a missing value, such as
  `expect(rows[0]?.name).toBe('Grim')`.
- Use `defined()` where the value is passed on, called or used further, and
  where `?.` would let the test pass on a missing value, such as with
  `toBeUndefined()` or a `.not` matcher.

`null` counts as a value.

## Dependency rules

- A workspace lists it under `devDependencies`, never `dependencies`.
- It depends on no other workspace package and on no framework, so every
  workspace, client-side or server-side, can use it. It is not a NestJS
  package, because it only holds pure functions called from specs.
- A helper tied to one package's types stays with that package, as `mockDb`
  does in [db](../db/index.md).
- The exported test helpers of `packages/db` must not import it, because they
  are built into `dist` and used by other workspaces that do not list it.

## Development

```bash
pnpm --filter @blood-bowl-tracker/test-support run test    # unit tests with coverage
pnpm --filter @blood-bowl-tracker/test-support run verify  # build + lint + typecheck + format + test
```

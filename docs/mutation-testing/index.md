# Mutation testing

[Stryker Mutator](https://stryker-mutator.io/) checks how well a package's
tests catch bugs: it makes small changes ("mutants") to the source, such as
flipping a condition or removing a statement, and re-runs the tests that
cover each change. A mutant the tests catch is _killed_; one they miss
_survives_ and points at behaviour no test pins down.

It is an on-demand local tool. It is not part of `pnpm verify` or CI.

## Setup

Everything is at the repo root:

- `stryker.config.mjs`: the one shared config every package uses.
- `pnpm mutate`: the root script that runs it against one package.
- The Stryker packages (`@stryker-mutator/core`, the Vitest runner and the
  TypeScript checker) are root devDependencies, pinned to one version. The
  shared config loads the runner and checker plugins from the root itself, so
  packages need no Stryker dependencies of their own.

Stryker runs with the package directory as its working directory, so it uses
that package's own `vitest.config.ts` and `tsconfig.json`. There are no
per-package Stryker files.

## Running it

Build first, because workspace dependencies resolve to their `dist/` output:

```bash
pnpm build
pnpm mutate packages/game-rules
```

The argument is the package directory relative to the repo root (any
`apps/`, `packages/` or `tools/` workspace). Without it, `pnpm mutate` prints
usage and exits without mutating anything.

The config mutates `src/**/*.ts` minus `*.spec.ts`, `*.test-helpers.ts` and
`*.module.ts`, the same files the package's coverage threshold counts. The
TypeScript checker drops mutants that would not compile, so they never show
up as survivors. Progress is printed while it runs, followed by a clear-text
table, and an HTML report is written.

### Narrowing the run

Extra arguments go straight to Stryker. To mutate only part of a package, pass
`--mutate` with globs relative to the package directory.

`--mutate` replaces the config's `mutate` list instead of adding to it, so
the exclusions for specs, test helpers and modules are lost unless you repeat
them. Pass everything as one quoted, comma-separated value. Repeating the
flag fails with a "too many arguments" error.

```bash
pnpm mutate packages/game-rules --mutate "src/advancements/**/*.ts,!src/**/*.spec.ts,!src/**/*.test-helpers.ts,!src/**/*.module.ts"
```

A single file can be narrowed to a line range by appending
`:startLine-endLine` to it, with the same exclusions after it:

```bash
pnpm mutate packages/game-rules --mutate "src/lasting-reductions/lasting-reduction.service.ts:1-40,!src/**/*.spec.ts,!src/**/*.test-helpers.ts,!src/**/*.module.ts"
```

After a narrowed run the clear-text table can still list files outside the
narrowed scope, because it includes results kept from earlier incremental
runs.

When you re-run after editing tests to confirm that a surviving mutant is now
killed, add `--force` to the narrowed command. An incremental re-run has
sometimes kept the old survivors after the tests changed, while a forced run
showed them as killed (see [Incremental mode](#incremental-mode)).

Other Stryker CLI options work the same way, for example `--concurrency 2`
to use fewer worker processes. `pnpm exec stryker run --help` at the repo
root lists every option.

Files built from heavily generic types, such as the oRPC router and procedure
builders in `packages/api-server` and `packages/api-contract`, can show every
mutant as `CompileError`: any change alters the inferred types, so the
TypeScript checker drops all of them and the score reads n/a. For those
files, re-run with `--checkers ""` to run the mutants without the compile
check. Vitest does not type-check, so the tests still decide whether each
mutant is killed. Incremental mode would otherwise reuse the earlier
`CompileError` results, and a later default run would reuse the checker-free
ones. `--force` reruns only the mutants in the scope you narrowed to, so
either force a rerun of every scope you rely on after switching checker
settings, or keep the checker-free results apart with
`--incrementalFile reports/mutation/stryker-incremental-no-checker.json`.

## Reading the report

When the run finishes, Stryker prints a table per file with the mutation
score (killed mutants as a share of all valid mutants) and the counts for
each status, and lists the surviving mutants with their file, line and
change.

The HTML report at `<package-dir>/reports/mutation/mutation.html` shows the
same results on the source: open it in a browser and click a mutant to see
its change and status. The statuses that matter most:

- **Killed**: a test failed with the mutant in place. The tests caught it.
- **Survived**: every covering test still passed. No test pins this
  behaviour down.
- **No coverage**: no test runs this code at all.
- **Timeout**: the mutant made the tests hang, usually an infinite loop;
  counted as detected.

## When to run it

Mutation testing is worth a run after writing or changing the tests for
non-trivial logic: branching, boundary checks, calculations, parsing and
classification. That is where a suite can clear the 90% coverage threshold
and still miss a flipped condition or an off-by-one.

Narrow the run to the files you touched with `--mutate` (see
[Narrowing the run](#narrowing-the-run)) rather than mutating the whole
package. A narrowed run finishes much sooner, and its survivors are about the
code you are working on. The table can still list survivors kept from earlier
runs on other files, so look only at the files you touched when triaging.

Skip it where a surviving mutant rarely means a missing test: thin wiring
that only forwards to collaborators, DI modules, generated code, and
declarative data such as configuration or definition tables.

It is a local aid, never a gate. It is not part of `pnpm verify` or CI, there
is no score target, and a lower score is not a failure in itself. What
matters is whether each survivor points at a real gap.

## Triaging survivors

Look at each surviving mutant, in the clear-text list or the HTML report, and
decide which of two kinds it is.

### Real gap

The mutant changes behaviour a caller can observe, and no test notices.
Typical examples:

- a flipped comparison, or an off-by-one at a boundary
- a removed statement or early return whose effect the caller can see
- a swapped operator or a changed return value
- a branch whose result no assertion checks

Fix it by strengthening an existing test, or adding a case, that asserts the
observable result. Then re-run the same narrowed command: incremental mode
retests only the affected mutants, so the re-run quickly confirms the mutant
is now killed. If a mutant you have just covered still shows as survived,
re-run with `--force` (see [Incremental mode](#incremental-mode)) before
concluding the new test misses it: after test edits, an incremental re-run
has sometimes kept a stale result that a full run showed as killed.

Drizzle query services have one common real gap: a mocked database returns
the same rows whatever is selected, so an emptied `.select({...})` field list
survives. Assert the selected keys, or the rendered SQL of a captured
argument, instead of only the returned rows.

### Equivalent or not worth chasing

The mutant cannot change observable behaviour, for example:

- a redundant guard that an earlier check already covers
- an ordering that does not affect the result
- a change only to log text, or to an error message that nothing asserts on
  or shows to a user
- a difference in performance only
- a blanked drizzle alias name (`.as('x')` or `alias(table, 'x')` becoming
  an empty string) that nothing else references: the generated SQL is
  invalid, but only a real database notices. Row-only assertions on mocked
  results cannot kill it. A test could capture the alias argument and assert
  it is non-empty, but an exact-spelling assertion would only pin a name
  nothing references, and even the non-empty check asserts how the query is
  built rather than what it returns, so it is accepted as a gap for the e2e
  suite instead. First check that no
  raw SQL fragment refers to the alias by name; if one does, say so when
  accepting it, because the mutant then breaks that reference too
- a fallback like `?? ''` that a later check rejects just as it rejects the
  mutated value, or a branch only an impossible input could reach (for
  example a value the database constraints rule out)

A mutant that could only be killed by a test pinning implementation detail
rather than behaviour belongs here too. Accept these consciously and move on;
nothing needs to be recorded in the code.

### Keep to the testing conventions

New and strengthened tests still follow the testing conventions in
`CLAUDE.md`: the service under test is built through
`Test.createTestingModule`, and mocks return canned values instead of
reimplementing a collaborator. Do not weaken those conventions to kill a
mutant. A survivor that could only be killed that way is not worth chasing.

## Incremental mode

Incremental mode is on. Each run saves its results to
`<package-dir>/reports/mutation/stryker-incremental.json`, and the next run
reuses the result of every mutant whose source and covering tests have not
changed, so after improving a test only the affected mutants are retested.

To ignore the saved results and test every mutant again, pass `--force`:

```bash
pnpm mutate packages/game-rules --force
```

## Generated files

All output lands inside the mutated package and is gitignored:

- `reports/mutation/`: the HTML report and the incremental state.
- `.stryker-tmp/`: the sandbox Stryker copies the package into while it
  runs. Stryker normally cleans it up after a successful run, but an empty
  `sandbox-*` directory can remain, and an interrupted run can leave more
  behind. It is safe to delete by hand.

## Troubleshooting

- **The run fails copying the sandbox with `ENOTSUP`.** In a git worktree,
  the gitignored `data` directories of the import tools are symlinks to the
  main checkout, and Stryker cannot copy them into its sandbox. Leave the
  directory out of the sandbox with `--ignorePatterns data`, which works as
  long as the package's tests do not read it (`tools/import-bbl`'s do not):

  ```bash
  pnpm mutate tools/import-bbl --ignorePatterns data
  ```

  It combines with `--mutate` like any other option.

- **The initial test run fails because a test reads files outside the
  package.** Stryker copies only the package into its sandbox, so a test that
  resolves a path from the repo root (for example `tools/workflow-lint`, which
  scans the repo's `.github/workflows`) cannot find it. Add `--inPlace` to run
  the mutants against the real files instead. Stryker restores them
  afterwards, but it can leave `stryker-setup-*.js` files in the package
  directory. They show up as untracked in `git status` and are safe to
  delete.
- **The run aborts at once with exit code 1.** A TypeScript error in a spec
  file stops the whole run. Fix the spec first.
- **There is no `mutation.json`.** The config has no JSON reporter. For
  machine-readable survivor data, read
  `reports/mutation/stryker-incremental.json`.
- **The table's "errors" column is not a list of survivors.** It counts
  mutants that did not compile or could not run.

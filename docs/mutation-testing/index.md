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

Other Stryker CLI options work the same way, for example `--concurrency 2`
to use fewer worker processes. `pnpm exec stryker run --help` at the repo
root lists every option.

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

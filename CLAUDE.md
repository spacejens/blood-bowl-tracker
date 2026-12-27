# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

See `README.md` for what this project is, and `docs/architecture.md` for how the repository is structured: its workspace index links each app, package and tool to its own docs page.

## Workflow

After making any change requested by the user, create a git commit with a message explaining what was changed and why.

### Keeping a branch in sync with main

When a feature branch needs to catch up with `main` during development, **merge** `main` into the branch (`git merge origin/main`) — do not rebase. Rebasing rewrites commit SHAs, which invalidates the SHA references already posted in PR review threads (a workflow this repo relies on — see `handle-pr-reviews`) and forces a force-push. If a developer explicitly asks Claude to rebase a branch onto `main` instead of merging, confirm that deviation via `AskUserQuestion` before doing it, calling out that it invalidates existing review-thread SHA references and requires a force-push. This is separate from how PRs land on `main` — those continue to merge via GitHub's merge-commit button, unchanged.

### Worktree discipline

When work is happening inside a git worktree, **every file edit and git commit must land inside that worktree** — never in the main checkout or another worktree. A stray edit or commit in the main checkout dirties it and breaks running multiple `implement` instances in parallel (the whole reason worktrees are used here).

- Every subagent shell command must be prefixed with `cd <worktree-path> &&`. Subagent shell sessions do not reliably persist a working directory across tool calls, and a dropped `cd` silently writes to the wrong checkout (commonly `main` in the primary repo).
- After a subagent reports a commit, verify it landed on the expected branch/worktree with `git log --oneline -1` and `git branch --show-current` (run from the worktree) before trusting the report.

## Developer prompts

When a Claude Code skill needs the developer to make a choice, use `AskUserQuestion` rather than printing plain text and waiting for a reply — it's more obvious the assistant is waiting for input, and keeps interaction consistent across skills.

- The tool always auto-adds a free-text "Other" entry, and this harness always also offers a "Chat about this" affordance automatically. Never add an explicit "Type something" or "Chat about this" option yourself — both are redundant with what's already provided.
- The tool requires at least 2 explicit options per question — that's a floor, not a target: give every question as many genuine, distinct options as there are real paths forward (often exactly 2, sometimes more). Never invent a filler option (e.g. a generic "Needs changes") just to satisfy the minimum.
- If a checkpoint genuinely has only one real path forward and no second option exists, don't force it through `AskUserQuestion` — use a plain conversational prompt instead.
- **Approving a long draft is the exception.** When a skill asks the developer to approve long text it wrote (an issue title and body, a written spec), do not use `AskUserQuestion`: the question renders on its own, so the developer can end up approving a draft they never saw. Instead, end the turn with the full draft as its only content — no tool call after it, and no separate text before it (fold the short result of any preceding tool call, such as a saved path or created issue URL, into that same message) — and close the same message with a plain-text ask to approve it or say what to change. The developer's reply continues the flow: an approval proceeds, and anything else is a revision request, after which the revised draft is shown in full again the same way. Never use `AskUserQuestion`'s `preview` field for this either. Every other choice still goes through `AskUserQuestion`, and the rules against filler or invented options still apply to it.
- **Option ceiling.** `AskUserQuestion` allows at most 4 options per question and at most 4 questions per call. When a skill defines more than 4 options for one **multi-select** decision, split them across multiple questions in a **single** call — the harness presents them in sequence and submits all answers together, so the developer answers once, and the union of the answers is the result. Preserve the skill's listed order, set `multiSelect: true` on *every* split question (not only the first), and word each question so it reads as a continuation of one decision rather than a fresh one. Note that `header` is capped at 12 characters, so it can rarely repeat the question text. Splitting only works because the answers combine: a **single-select** decision with more than 4 mutually exclusive options cannot be split this way — narrow the list, or group the options and ask a follow-up question to drill into the chosen group.
- **Don't invent options.** Never add an option a skill did not define — in particular no "None", "Neither", "All", or "Both". On a multi-select, "none" is already expressed by selecting nothing and "all" by selecting everything, so such an option is redundant and makes the answer ambiguous.

## Technology stack

- **Runtime:** Node.js (managed via nvm; activate with `source ~/.nvm/nvm.sh`)
- **Package manager:** pnpm 12 with workspaces (`pnpm-workspace.yaml`), provisioned through Corepack. Node 25 and later no longer ship Corepack, so each nvm-installed Node version needs it installed separately. After `nvm install`, run `npm install -g corepack`, then `corepack enable` followed by `corepack enable pnpm`. Corepack reads the pinned version from `packageManager` in `package.json`. Do not install pnpm with `npm install -g pnpm`, and do not call a pnpm binary by absolute path or put a Node version on `PATH` by hand to work around a missing `pnpm`: child processes would run under a different Node than the one being verified. If `pnpm` is missing after a Node version change, stop and ask the developer to complete this setup, because a worktree-isolated session cannot source nvm.
- **Apps:** NestJS 11 on Express, TypeScript
- **Testing:** Vitest

## Commands

`pnpm verify` (build + lint + typecheck + format + test) runs from the repo root for all workspaces, or inside a workspace for just that one. The 90% coverage threshold is enforced by `pnpm test`. Other scripts are in each `package.json`.

Run a single test file: `pnpm exec vitest run src/path/to/file.spec.ts`

The coverage table's "Uncovered Line #s" column can miss partly covered branches. If a branch shortfall does not match it, read `coverage/coverage-final.json`.

## Inspecting real Discord messages

When an issue or the developer links a Discord message (for example a TP feed notification the bot mishandles), fetch its raw payload, embeds included, instead of guessing its shape or asking the developer to paste it:

```bash
node tools/production-ops-cli/dist/main.js fetch-discord-message <message-link>
node tools/production-ops-cli/dist/main.js fetch-recent-discord-messages <channel-id> <count>
```

Both need the CLI built (`pnpm build`, if `dist/` is missing) and `apps/discord-bot/.env.production` in the checkout they run in; from a worktree, copy it from the main checkout if missing. See `docs/production-ops-cli/index.md`.

## Accessing TourPlay

Never make your own request to TourPlay (TP), neither to its API nor to its
website. That rules out every improvised route: one-off scripts, `curl` and
other command line requests, web fetching, and code or navigation in a
browser. This applies to all investigation and development work, including
by subagents.

1. Use already downloaded source data when it covers the question
   (`tools/import-tp/data/`, `tools/download-tp/data/`). A worktree may not
   see all of it, so from a worktree also look in both directories of the
   main checkout.
2. Otherwise either run `tools/download-tp` or trigger a live import on a
   locally run bot, never the production one.
   - `tools/download-tp` saves the API responses as local JSON files to read.
     It downloads everything its config lists, so narrow
     `download.tournaments` and `download.rulesSets` to what the question
     needs (`[]` skips either), and restore the config afterwards. In a
     worktree the downloaded files disappear with it, so tell the developer
     about any worth keeping. See `docs/download-tp/index.md`.
   - A live import, started with `/importtp` or through the TP feed, writes
     what it fetches into the local database. See
     `docs/discord-bot/slash-commands/import-tp.md`.
3. If neither can get what is needed, say what could not be verified. Do not
   look for another way in, and if TP refuses a request, do not work around
   the refusal.

This is about Claude's own work. It does not change how the deployed
application or the TP tools fetch data.

## NestJS conventions

Each feature area gets its own module (`@Module`) grouping controllers, services, and providers. Scaffold new features with:

```bash
pnpm exec nest generate module <name>
pnpm exec nest generate controller <name>
pnpm exec nest generate service <name>
```

Entry point is `src/main.ts`; the root module is `src/app.module.ts`. Import new feature modules into the root module.

## Service vs. loose function

Prefer a NestJS `@Injectable()` service for all logic in NestJS-enabled
packages/apps. A loose exported function is only appropriate when one of these
six cases applies:

1. **Generic over entity/table type.** The function does I/O but is
   parameterized by a compile-time generic (a raw DB handle, `PgTable`, or
   similar passed explicitly), not a concrete injected provider. NestJS DI
   resolves dependencies by token at module-setup time; it doesn't model "this
   class needs to operate on whichever entity table the caller has in mind right
   now." Forcing these into services means either losing the generic's
   compile-time type safety or multiplying into one boilerplate subclass per
   entity, for no runtime benefit. Reference: `packages/game-data-queries/src/shared/count-all.ts`
   and the `packages/game-data/src/shared/*.ts` helpers, plus the shared
   building blocks those helpers use from `packages/db`: `isUniqueViolationOn`
   (`packages/db/src/unique-violation.ts`, the pure 23505 classifier for their
   race recovery) and `asBaseTable` (`packages/db/src/as-base-table.ts`).

2. **Pure assembly wrapped by a factory service.** A function that declaratively
   builds a data structure — not one that performs application logic — and is
   always invoked from a thin `@Injectable()` factory that supplies the real,
   already-injected dependencies once at construction. The factory service is
   what makes this safe: DI still resolves every real dependency; the pure
   function is just the (testable, framework-free) shape of the assembly step.
   Reference: `FactTreeFactoryService`/`buildFactTree` in
   `apps/discord-bot/src/insights/`.

3. **Bootstrap function that runs before DI can supply it.** A function that
   runs at module-definition time (building `@Module` metadata, a
   `DynamicModule`, or a provider object), or before any Nest context exists
   (a CLI entrypoint that creates the context), or that constructs the very
   instance NestJS DI will then manage (a module's `useFactory`), cannot itself
   depend on injection: there is no injector yet, or using it would be
   circular. References: `createDb` (`packages/db/src/db.ts`) and
   `createApiClient` (`packages/api-client/src/client.ts`) as `useFactory`
   bootstraps; `createRegistryProvider` and `createReviewAppModule`
   (`packages/review-harness/src/`) at module-definition time; `runCli`
   (`packages/cli-shared/src/run-cli.ts`) before the Nest context exists. The
   exemption covers only the bootstrap step itself. Logic a bootstrap merely
   *hands to* the instance it builds is still a service, injected into the
   module's factory and passed in. Example: the retrying `fetch` that
   `createApiClient` gives `RPCLink` is `ResilientFetchService`
   (`packages/api-client/src/resilient-fetch.service.ts`).

4. **Framework-agnostic package.** `packages/api-contract`,
   `packages/test-support` and `tools/eslint-rules` have no NestJS dependency at
   all. Adding one solely to satisfy this convention would be a real
   architectural regression.

5. **Class factory for a base service.** A function that takes per-subclass
   configuration (a config object, or a couple of plain arguments) and returns
   an `@Injectable()` base class that concrete services `extends`. DI manages
   the subclass, which is usually a declarative one-liner. An abstract class
   with template methods would force every subclass to override methods just
   to return constant data. What actually varies per subclass is declarative
   configuration, and a config object expresses that directly. To keep future
   cases predictable, the exemption holds only while all three of these do:
   - the function returns only the class: no other value, no side effects;
   - the configuration is declarative data, such as DI tokens, file names,
     schemas, defaults, or a one-line selector/formatter like
     `(client) => client.leagues`, never a collaborator to call or a place to
     hide application logic;
   - no application logic in the factory body; all behaviour lives inside the
     returned class (deriving a constant from the config, such as a file name,
     is fine).

   References: `createConfigLoaderServiceBase` (`packages/config-loader/`);
   `createUpsertImportServiceBase`, `createImportConfigServiceBase`,
   `createSourceConfigServiceBase` (`packages/import/`);
   `createReviewConfigServiceBase` (`packages/review-harness/`).

6. **Query fragment beside the schema.** A function in `packages/db`, next to
   the table it is about, that only builds a SQL fragment (a condition or a
   selected expression) for the caller's own query. All three must hold:
   - its only parameter is that table, or an `alias()` of it, so a query
     joining the table twice can say which one it means;
   - it does no I/O and takes no DB handle or other collaborator;
   - it states what the table's own columns mean (such as when a match counts
     as played), not a feature's filtering or application logic.

   Reference: `packages/db/src/schema/game-data/match-played.ts`. A function
   that merely takes a table argument does not qualify under this case or
   under case 1.

**Everything else becomes a service — including pure data-transformation
functions with no dependencies of their own** (string escaping, formatting, tree
traversal, object/error construction, etc.). These could stay loose without
correctness problems, but the codebase standardizes on services for consistency:
one predictable place to look for logic, and no per-file judgment call.

A function that takes an already-injected NestJS provider as a parameter and
simply calls it is the clearest violation and must become a service (or a method
folded into an existing service, or a thin injectable wrapper).

See "Testing services" below for how services are tested.

## Testing services

Every `*.spec.ts` that tests a NestJS service builds it through a
`Test.createTestingModule`, with the service under test as the **only** real
provider and every injected dependency supplied as a `vitest-mock-extended`
mock. Each test gets a freshly-compiled module and fresh mocks, so no state
leaks between test cases. Direct instantiation (`new XService(...)`) is
forbidden in spec files and enforced by the custom
`local/no-direct-service-instantiation` ESLint rule (in `tools/eslint-rules`,
scoped to `*.spec.ts`, `*.e2e-spec.ts`, and `*.test-helpers.ts`). The rule
matches by class-name suffix and covers every suffix `@Injectable()` classes
in this repo actually use — `*Service`, `*Parser`, `*Processor`, `*Reader`,
and `*Middleware`. A future `@Injectable()` class named with a suffix outside
that list would not be caught by it — the rule is a suffix heuristic, not
decorator-aware — and would rely on review, not lint, to stay on the pattern.

```ts
describe('CoachesImportService', () => {
  let service: CoachesImportService;
  let client: DeepMockProxy<ApiClient>;
  let runner: MockProxy<ImportRunnerService>;

  beforeEach(async () => {
    client = mockDeep<ApiClient>();
    runner = mock<ImportRunnerService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        CoachesImportService,
        { provide: API_CLIENT, useValue: client },
        { provide: ImportRunnerService, useValue: runner },
      ],
    }).compile();
    service = moduleRef.get(CoachesImportService);
  });

  it('returns the upsert result on success', async () => {
    client.coaches.upsert.mockResolvedValue(upsertResult);
    // ...
  });
});
```

**Two idioms for compiling the module, chosen by fit — not two conventions.**
Both build the same `Test.createTestingModule` shape; they differ only in where
the compile happens:

- **`beforeEach` (above)** when the subject is the same across the suite and each
  test only varies stubbed *return values* after construction
  (`client.coaches.upsert.mockResolvedValue(...)`). This is the default.
- **A per-test `makeService(...)` factory** when the subject must be
  *constructed differently per test* — where a collaborator's behavior is an
  *input* that has to exist before the service is built, not a value stubbed
  afterward (e.g. a reader seeded with specific source pages, or a dependency
  mock returning a specific entity vs. `undefined`). Each test calls
  `makeService(seed)` with just the collaborator it cares about; give the
  factory's parameters sensible mock defaults so a test overrides only what it
  needs. This reads better than building a default subject in `beforeEach` and
  reconfiguring it in most tests. See e.g.
  `tools/import-bbl/src/coaches/bbl-coaches-import.service.spec.ts` and
  `apps/discord-bot/src/deepdive/facts/coach-deepdive.service.spec.ts`.

  Prefer `beforeEach` when it fits; reach for the factory only when per-test
  construction genuinely earns it. Either way, compile a fresh module per test.

- **Services with no injected dependencies use the identical shape**, with
  `providers: [TheService]` only. There is no exception and no per-file judgment
  call — the same rationale this file gives for making every piece of logic a
  service.
- `mock<T>()` for flat dependencies; `mockDeep<T>()` where the test reaches
  through nested properties (e.g. `client.coaches.upsert`).
- Mocks are built fresh per test — never module-level — and each test stubs only
  the methods it needs. Never pass a *real* collaborator: a test about one
  service must not silently exercise another service's concrete behavior.
  This also covers mocks of objects a service constructs itself rather than
  receives by injection, such as a third-party library client replaced through
  `vi.mock`: a helper builds a fresh set per test and hands it to the module
  mock (see `packages/discord-client/src/discord-js-mock.test-helpers.ts`).
  `vi.clearAllMocks()` alone is not a substitute, because it keeps
  implementations set by earlier tests.
- **A mock returns the canned responses the test expects — it never
  reimplements the collaborator's real logic.** Copying a collaborator's
  algorithm into its mock (so the mock "computes" the right answer) just
  smuggles the real implementation back in: the test then exercises a *copy* of
  the collaborator, drifts from it, and stops isolating the service under test.
  Stub the specific value each test needs and assert what the service under test
  *does* with it. The collaborator's own algorithm is tested in the
  collaborator's own spec, not re-derived here. (Test-helper modules are
  test-only: `local/no-test-helper-imports` forbids production code from
  importing a `*.test-helpers.ts` or `@blood-bowl-tracker/test-support`.)
- `moduleRef.get(TheService)` means every test also verifies the service's own DI
  metadata.

**drizzle queries.** Services that build fluent drizzle chains cannot be tested
with a plain auto-mock, which does not self-chain builder methods. Use
`mockDb(...rowsPerQuery)` from `@blood-bowl-tracker/db/test-helpers` (source:
`packages/db/src/test-helpers/db-mock.test-helpers.ts`) — see that file for the
exact shape it returns, how to assert on captured query calls, and how to assert
on transactional writes via the returned `transaction` mock.

**Module composition is one deliberate exception.** A handful of
`*.module.spec.ts` files (e.g. `packages/import/src/import.module.spec.ts` and
each `tools/import-*/src/app.module.spec.ts`) compile the *real* module with its
*real* providers, on purpose — their job is to verify the whole dependency graph
wires together, which mocking would defeat.

**A pure, dependency-free formatting service is the other.** A service whose
only job is deterministic text/markup assembly — no I/O, no branching on
external state — may be passed as a real provider to a spec that asserts on
its *output* (e.g. `packages/review-harness/src/html.service.ts`, which
reaches the renderer specs that build HTML fragments via the shared package
rather than being tool-local). Mocking it would leave the actual generated
markup unasserted, which defeats the point of those tests; passing the real
thing carries none of the coupling risk the "never pass a real collaborator"
rule guards against, since there is no concrete *behavior* to drift from —
only pure formatting.

This extends to a **pure chain** of any depth: a formatting service whose
collaborators are themselves pure formatting/decision services, where every
link is deterministic, has no I/O or external state, and depends only on
other pure links of the chain (or on nothing). E.g. `PlayerKillsSectionService`
(`apps/discord-bot/src/deepdive/facts/`) depends only on
`PlayerKillerInfoFormatterService`, which in turn depends only on
`PlayerRowButtonService`, a pure decision service with no constructor
dependencies. Passing the chain real still carries no coupling risk: no link
has I/O or external state to drift from. Once any collaborator in a
chain is passed real, every link below it must be real too; a spec whose
*subject* is a chain member still mocks that subject's own collaborators under
the normal rule. A mocked link beneath a real one defeats the point of
asserting the actual rendered output, and leaves the real links' DI metadata
resolving against a stand-in. It does not extend to a service with
any dependency that has I/O, external state, or further impure dependencies
— those chains must still be mocked as normal, at the first link that isn't
pure.

**A pure, dependency-free decision service may also be passed real as one
collaborator among an otherwise-mocked subject's dependencies.** The two
carve-outs above require the *subject under test* to itself be pure end to
end. A decision service can independently be genuinely dependency-free (no
constructor, no I/O, no external state) while sitting as *one* dependency of
a subject that has other, I/O-bearing collaborators — those other
collaborators are still mocked as normal. Passing the pure one real still
carries no coupling risk, for the same reason as the carve-outs above: it has
no I/O or external state to couple to — its concrete classification behavior
remains intentionally exercised by the test, not sidestepped. Example:
`UpsertHandlerService` (`packages/api-server/src/upsert-handler.service.ts`)
— pure exception classification and object shaping, no constructor — is a
real provider in `rpc-router-factory.service.spec.ts` and its
`rpc-router-factory.test-helpers.ts` harness, alongside every `game-data`
entity service mocked normally. A mock is free to return canned values as
usual; the risk is specifically a mock that reimplements the classification
logic itself, which then risks drifting from the real implementation as new
cases are added.

**A pure chain may likewise be passed real inside an otherwise-mocked
subject.** When the subject under test has I/O-bearing collaborators (mocked
as normal) and also depends on a pure chain, the chain's members are passed
real, end to end, while every other collaborator stays mocked. Examples:
`PlayerDeepdiveService`
(`apps/discord-bot/src/deepdive/facts/player-deepdive.test-helpers.ts`) mocks
its database, timeout and entity-component collaborators, and passes
`PlayerKillerInfoFormatterService` → `PlayerRowButtonService` (plus its other
pure formatting services) real. `OnThisDateFactsService`
(`apps/discord-bot/src/insights/facts/on-this-date.service.spec.ts`) does the
same only in its separate "OnThisDateFactsService with real formatting
collaborators" describe block; the main suite mocks those collaborators under
the normal rule.

**Logging does not make a service impure.** Writing log output (a Nest
`Logger` call) is a side effect, but it is not I/O or external state for the
purposes of "pure" in this file. A service whose only side effect is logging
is still pure: logging alone never disqualifies it from the pure-service
carve-outs above, though their other conditions still apply. Its spec
may spy on `Logger.prototype` to assert or silence the output. Example:
`TpFeedParserService` (`packages/parse-tp-feed/`), which warns about a
notification it cannot read.

## Mutation testing

`pnpm mutate <package-dir>` runs Stryker mutation testing against one package
on demand (run `pnpm build` first). It is worth a run after writing or
changing tests for non-trivial logic (branching, boundaries, calculations,
parsing/classification), narrowed with `--mutate` to the touched files. It is
a local aid, not a gate: not part of `pnpm verify` or CI, and there is no
score target. See `docs/mutation-testing/index.md` for narrowing the run,
reading the report, and triaging surviving mutants.

## Function parameter limit

Functions and methods take at most 3 parameters — enforced repo-wide by the
custom `local/max-function-params` ESLint rule (in `tools/eslint-rules`). Beyond
three, pass a single named options-object type instead of positional parameters;
this keeps call sites readable and prevents transposing two same-typed arguments.

**Constructors are exempt** — NestJS DI constructors routinely inject 5+
providers, which are typed, compiler-checked, and wired by the framework rather
than hand-ordered by a caller, so the fragility the rule guards against does not
apply. Do not refactor DI constructors into props objects to satisfy the rule.

## TypeScript conventions

The compiler (`tsconfig.base.json`) and ESLint enforce what they can check.
These rules cover the rest, in test code too:

- **Optional values, by meaning.** Use `?` when the caller may leave the key
  or argument out. Use `| undefined` when it must be supplied but may have no
  value, and for return types. For properties the compiler enforces the
  difference (`exactOptionalPropertyTypes`): `x: undefined` does not fit
  `x?: T`. To forward a value that may be missing to such a property, omit the
  key: `...(x !== undefined && { x })`. If the producer always supplies the
  key, declare it `x: T | undefined` instead. Combine both forms only where
  passing `undefined` and leaving the key out are both genuinely needed, such
  as a test helper's overrides, and say why in a comment.
- **Indexed reads may be missing** (`noUncheckedIndexedAccess`). In production
  code, prefer a form that needs no index. Otherwise handle the missing value as
  the outcome it is, or throw an error naming the broken invariant; never
  silence it with `!`, `as` or a made-up `??` default. In tests, use `?.` only
  where the assertion still fails on a missing value, and `defined()` from
  `@blood-bowl-tracker/test-support` everywhere else.
- **No casts that hide a real type** (`as`, `as unknown as`). Prefer
  narrowing, `satisfies`, or fixing the source type.
- **The narrowest meaningful type** for parameters, fields and variables: a
  domain enum or union rather than `string`, and a named type rather than
  `object`, `Record<string, unknown>` or a repeated inline shape.
- **Readable types.** Name complex or repeated types. Avoid deeply nested
  utility types where a plain declaration says the same.
- **Built-in constructs over hand-rolled helpers.** The target is ES2025, so
  use what the language offers: Set methods (`difference`, `isDisjointFrom`),
  iterator helpers, `Map.groupBy`, `Promise.withResolvers`, `RegExp.escape`.
  ESLint enforces the clear cases. For the rest, use one where it makes the
  code clearer or safer, not only because it is newer. SWC has no `es2025`
  target, so its configs say `esnext`.

Existing code may not follow these yet. Apply them to code you write or change.

## Maximum file size

TypeScript files stay under a line ceiling — enforced repo-wide by ESLint's
built-in `max-lines` rule in `eslint.config.ts`. Source `*.ts` files may be at
most **500 lines**; `*.spec.ts` test files at most **1000 lines**. Both counts
exclude blank and comment lines (`skipBlankLines` + `skipComments`), so the
limit reflects actual code, not whitespace or JSDoc. Spec files get a higher
ceiling because unit tests are more verbose and less complex by nature (repeated
setup/assertion patterns per case), and the tests for a piece of code are often
longer than the code itself.

**`apps/discord-bot/src/insights/fact-tree.ts` is exempt** — it is a declarative
data structure (the fact-tree definition), not logic, so its size does not carry
the complexity risk the rule guards against, and splitting it would fragment one
coherent piece of data across files.

When a file grows past its limit, split it rather than suppressing or raising the
limit: extract one or more focused services/modules from a source file, or split
a spec file into multiple files grouped by the functionality under test (sharing
setup via a `*.test-helpers.ts` module, which is exempt from coverage).

Committed project documentation (`docs/**`, excluding the gitignored
`docs/plans/` and `docs/superpowers/`) is capped at 500 lines too, counting
every raw line including blanks, enforced by the custom `max-file-lines`
markdownlint rule (in `tools/markdownlint-rules`) via the root
`.markdownlint-cli2.jsonc`. When a doc grows past the limit, split it into
topic pages under the same directory, with the original filename becoming a
short index page linking to the new ones. See `docs/import-tp/file-format.md`
and `docs/discord-bot/production-hosting.md` for two existing examples of this
pattern.

## Code comments

Comments in code and curated data explain the current state and why it is that
way. Never reference an issue number ("(issue #NNN)") or use "previously X, now
Y" framing: those belong in commit messages and PR descriptions and rot as the
code changes. When fixing this in a diff, sweep every added line of the diff,
not only the lines a reviewer flagged.

## Adding a new workspace package

1. Create the folder under `apps/`, `packages/`, or `tools/` with its own `package.json`.
2. Name it `@blood-bowl-tracker/<name>` and set `"private": true`.
   Its `tsconfig.json` extends `../../tsconfig.base.json` and lists only the
   options that really differ.
3. Run `pnpm install` from the root to link it into the workspace.
4. Add a docs page for it at `docs/<name>/index.md`, describing its purpose,
   what it owns and its dependency rules; list the folder in
   `docs/spec-conventions.md`'s directory structure and doc styles; and add a
   one-sentence entry linking to the page under `docs/architecture.md`'s
   "Workspace index". If it takes part in the download → import → consume
   pipeline, also add a one-line entry to that file's "Tool/app
   relationships" section.
5. Give a new `packages/` package the NestJS structure of `packages/import`
   (modules and services, `reflect-metadata` as a real dependency), even while
   it has no providers yet; do not call it "NestJS-free" just because it is
   currently empty. The exception is a framework-agnostic package (case 4 of
   "Service vs. loose function").
6. If `apps/discord-bot` or a package it depends on needs the new package at
   runtime, add it to `apps/discord-bot/Dockerfile` in all three places (the
   two `package.json` copy lists and the built `dist` copy); otherwise
   `docker-build` fails with "Cannot find module".

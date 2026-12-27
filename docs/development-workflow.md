# Development Workflow

Development in this project is structured by a set of Claude Code skills — see the subsections below for what each one does.

Most skills isolate their work in its own git worktree and converge on a pull request, so human review and merge always happen outside the Claude workflow and every change is visible on GitHub before it lands. The exceptions are skills that produce no working-tree change to isolate or merge: `write-issue` and `codebase-review`, whose only output is GitHub issues rather than a code or doc change, and `deploy-local` and `deploy-production`, which operate a running deployment (local or production) rather than change the repository. `local-hygiene` sits in between: it always works in its own worktree, but opens a PR only when its cleanup committed something.

Each skill's own `SKILL.md` under `.claude/skills/` is the source of truth for its exact phase-by-phase behavior — this document only orients you to which skill to reach for and how they fit together. A change that makes a skill stale updates it in the same PR; see [Keeping skills current](#keeping-skills-current).

## implement

Builds a feature end-to-end: from a GitHub issue (`/implement 42`) or a free-form description (`/implement Add player stats endpoint`), through brainstorming a spec, writing an implementation plan, implementing it task-by-task with tests, self-review, opening a PR, and then waiting for the automated review bot's review and driving it to completion through `handle-pr-reviews`. This is the default entry point for any new feature or bug fix.

`implement` picks the branch name itself rather than asking: it keeps the issue number (or a `feature-` prefix in ad-hoc mode) and the important words of the title (or description), and shows the chosen name in its status line once the worktree is ready.

A change that alters stored data or the schema ships its own fix to existing data: a migration or a manual batch, never a re-import — see [Changing data in a long-lived database](database.md#changing-data-in-a-long-lived-database). `implement` checks this for every task it implements.

After writing tests for non-trivial logic, an implementer may run a narrowed mutation test (`pnpm mutate` on just the touched files) to find behaviour those tests do not pin down. It is an optional local aid: never a gate, never a developer prompt, and not part of `pnpm verify` or CI. See [Mutation testing](mutation-testing/index.md) for when it is worth running and how to triage surviving mutants.

## handle-pr-reviews

Processes reviewer feedback on an already-open PR (`/handle-pr-reviews`, or `/handle-pr-reviews <N>` for a specific PR). Finds unhandled inline and top-level comments, fixes or rejects each with verification, pushes the results, and replies to every comment, except a pure acknowledgement in an existing thread, which it resolves without a reply. Run this after a PR — from `implement` or otherwise — receives review feedback, including Claude's own self-review comments.

## code-hygiene

Runs a fixed set of code cleanup checks — Node version updates, unused dependency/dead code removal, a security audit, workspace version consistency, obsolete or risky `pnpm-workspace.yaml` overrides and release-age exclusions, circular dependency detection, the browser identification the TP scraper presents, the version labels on pinned GitHub Actions, lint, and format — and opens a PR with the results (`/code-hygiene`). Unlike `implement`, there's no specification or planning step: the checks and their order are fixed. Run this periodically, or whenever the codebase needs a cleanup pass, independent of feature work. Its counterpart for the developer's machine rather than the repository is [`local-hygiene`](#local-hygiene).

### Dependency and action updates

- Ordinary dependency and Docker image updates are not part of this skill — Renovate opens those PRs on its own, configured by `renovate.json5` at the repo root, once the [Renovate GitHub App](https://github.com/apps/renovate) is installed on this repo.
- Installing the app is a one-time manual setup step; `renovate.json5` alone does not install or grant it access.
- Every action in `.github/workflows/` is pinned to a full commit SHA, with its version as a trailing comment; Renovate keeps those pins current.
- Action updates always wait for a human to merge them.
- `pnpm lint` fails on any action not pinned this way (see [workflow-lint](workflow-lint/index.md)).

## local-hygiene

Cleans up the developer's local environment around the repository (`/local-hygiene`), so stale state does not mislead later Claude sessions or waste disk space. Like `code-hygiene` it has no specification or planning step: it walks a fixed list of areas in a fixed order.

1. Specs and plans in `docs/plans` and `docs/superpowers` whose issue or PR is finished.
2. Auto-memories: obsolete ones are deleted, and ones useful to every developer are moved into `CLAUDE.md`, a skill or `docs/`.
3. Worktrees and local branches whose PR merged or closed.
4. Docker containers, volumes and images left behind by worktrees that no longer exist.
5. Gitignored config drift, reported only.
6. nvm Node versions other than the pinned one, and the pnpm store.
7. Paths, scripts and workspace names in the skills and `CLAUDE.md` that no longer exist.
8. Stray untracked and ignored scratch files.

Every area shows its findings in full and asks before deleting anything, since local state cannot be recovered from git; leaving an item is always an option. The `tools/dev-workflow-cli` subcommands `list-stale-plans`, `list-stale-worktrees` and `check-stale-references` gather the findings for areas 1, 3 and 7 (see [dev-workflow-cli](dev-workflow-cli/index.md)). Only migrating a memory and fixing a stale reference change committed files; when either happened, the run ends in a PR like `code-hygiene`'s, and otherwise it ends with a summary and no PR. Run it whenever the machine feels cluttered; it complements `wrap-up`, which cleans up after one finished piece of work.

## finish-renovate-pr

Takes one stuck Renovate dependency-update PR to a mergeable state (`/finish-renovate-pr 544`).

- Renovate opens these PRs on its own and automerges npm and docker-compose patch and minor updates once CI passes.
- Everything else — major bumps, `drizzle-orm`/`drizzle-kit` updates (which never automerge), GitHub Actions updates, and anything whose CI fails — waits for a human.
- This skill investigates why a given one is stuck:
  - checking whether Renovate's release-age status holds it, and whether that can ever pass
  - reading Renovate's own PR body and changelog links
  - reading the failing CI job's logs
  - reading how the dependency is actually used here
- It makes whatever code changes the update needs, and pushes them back onto Renovate's own branch so the existing PR is updated in place.
- When CodeRabbit skips the bot-authored PR, an Opus subagent reviews the pushed fix instead.
- It never opens a new PR, so the PR's number, its `renovate:<updateType>` label, and its review history all survive.

It takes a **pull request** number rather than an issue number, and handles one PR per run. Two consequences of pushing onto Renovate's branch are worth knowing:

- Renovate stops rebasing a branch once it carries commits it did not author.
- Ticking the "rebase/retry" checkbox in its PR body after that point discards those commits — so merge the PR rather than asking Renovate to retry it.

Often the outcome is that no code change is needed at all: a green major bump or drizzle bump is stuck only because `renovate.json5` deliberately does not automerge it, and the skill then reports it as ready for human review and stops without pushing anything.

## wrap-up

Verifies that work the developer says is finished is actually finished — checks the PR really merged on GitHub and that nothing was left uncommitted or unpushed outside the worktree — then offers to stop local Docker containers, remove the git worktree, and delete the local branch. Most often triggered conversationally (e.g. "that's merged"), though the developer can also run `/wrap-up` directly; run this after an `implement` or `handle-pr-reviews` cycle's PR has merged.

## deploy-local

Builds and starts the full stack locally via Docker Compose, and confirms both containers come up healthy (`/deploy-local`), so a developer can see a change running end-to-end.

It can also run, against the running instance:

- the `tools/import-bbl` and `tools/import-tp` data imports
- restoring a production database backup
- the full import of a scratch-built database (every importer in order, BBL and TP twice)
- the manual import
- the match/player/race/star player review tools
- SchemaSpy diagram generation

It is invoked directly, or offered by `implement` after a PR is created and by `handle-pr-reviews` after pushing fixes.

It leaves the containers running — it's a manual-inspection tool, not a one-shot smoke test.

## deploy-production

Operates the already-deployed production Discord bot on Fly.io and Neon (`/deploy-production`):

- check deployment status
- apply the production configuration file to Fly as secrets
- restart the machine
- roll back to a previous release
- trigger a redeploy of current `main` without a new merge
- restore a backup into production
- run read-only queries against the production database
- run the manual/BBL/TP importers against production, one by one or as the full import of a scratch-built database

It does not perform normal deploys — those happen automatically in GitHub Actions on every merge to `main` (`.github/workflows/deploy.yml`); the closest thing offered here is dispatching that same workflow against the current `main`.

Applying the configuration file, restarting, rolling back, and triggering a redeploy are restricted to the main checkout — they are repo-wide, branch-independent operations, not tied to any particular piece of feature work.

See `docs/discord-bot/production-hosting.md` for the underlying commands this skill wraps.

## write-issue

Turns a free-form idea (`/write-issue <text>`) into one or more well-worded GitHub issues, through a short clarifying dialogue on purpose and scope. Can produce several issues from one request (e.g. "find the remaining gaps in X and write an issue for each"). Matches this repo's existing issue style — plain-text intent, not overly specific — so issues stay a durable statement of need rather than a stale implementation spec. Independent of the `implement` cycle; the issues it creates are picked up by `implement` later. Before creating each issue it shows the full draft as a message of its own and waits for a plain-text reply approving it or saying what to change, the same way `implement` has its written spec reviewed.

## codebase-review

Reviews the whole codebase against a fixed list of criteria — repo conventions no ESLint rule enforces, whether the language target is current and well used, plus documentation quality — and, once you confirm what it found, reports it as GitHub issues (`/codebase-review`). It changes nothing and opens no PR; see `.claude/skills/codebase-review/SKILL.md` for the exact criteria and confirmation flow. Run it periodically, independent of feature work; `code-hygiene` is its counterpart for the mechanical checks a tool can fix on its own.

## Continuous integration

Every pull request triggers the GitHub Actions workflow in `.github/workflows/ci.yml`. Four of its jobs run the same checks as the local `pnpm verify` script, but as separate, individually visible jobs so a failure points straight at the check that broke:

- **`lint`** — `pnpm build` then `pnpm lint`
- **`typecheck`** — `pnpm build` then `pnpm typecheck`
- **`test`** — `pnpm build` then `pnpm test`
- **`format`** — `pnpm build` then `pnpm format`

Each of those four is self-contained: it checks out the code, provisions pnpm via Corepack and Node via `.nvmrc`, installs with `--frozen-lockfile`, and rebuilds the workspace before running its check.

Further jobs have no `pnpm verify` counterpart — they check things only CI is set up to check:

- **`docker-build`** — builds the `apps/discord-bot` Docker image with `docker compose up -d --build discord-bot`, then starts it against a throwaway Postgres and waits for Nest's `Nest application successfully started` log line and for a TCP connect to port 3000 to succeed.
  - A broken Dockerfile surfaces on the PR rather than on the deploy that follows a merge.
  - So does a build that succeeds but whose container cannot start, such as a runtime-stage `COPY` list missing a workspace package.
  - A final step fails the job if the container's main process (PID 1) runs as root (uid 0) instead of the unprivileged `node` user.
  - No Discord token is involved: the job copies `apps/discord-bot/.env.example` to `.env` as a placeholder.
  - The container's background Discord connection attempts are expected to fail and are not checked.
- **`schemaspy-build`** — starts postgres, runs the `packages/db` migrations against it, and generates the diagram with `pnpm run db:diagram`. SchemaSpy has no Dockerfile of its own, so what this validates is that the prebuilt public image pulls and runs successfully against this repo's actual schema and config.
- **`migration-changes`** — diffs the PR against its base branch and reports whether anything under `packages/db/migrations/` changed. It needs no secrets; it only decides whether `migration-check` runs.
- **`migration-check`** — runs only when `migration-changes` found migration changes.
  - It restores the newest production backup into a throwaway `postgres:18` service with `backup-cli verify`, then applies the PR's migrations to it with the db package's `db:migrate`, so a migration that only fails on real data (a new `NOT NULL` constraint, a backfill) fails the PR instead of the deploy.
  - A failure in the "Verify newest backup" step is a problem with the backup; one in "Apply pending migrations" is the PR's migration.
  - It uses the `production-backup-verify` environment (read-only bucket token); see [Database backups](discord-bot/production-backups.md#migration-check-on-pull-requests) for the one-time environment change it needs and its trust trade-off.
  - Fork PRs skip it, since forks get no secrets, so a fork PR touching migrations passes without the check.

All of these run in parallel, except that `migration-check` waits for `migration-changes`.

A final job, **`gatekeeper`**, depends on all of them and fails if any of them failed or was cancelled; a skipped job (such as `migration-check` on a PR without migration changes) counts as passing. It is the single status check branch protection requires — so the jobs behind it can be added, removed, or renamed later by editing only the workflow file, without ever touching the branch protection ruleset.

### Requiring the gatekeeper check (one-time, manual)

Branch protection is configured by hand in the GitHub UI via **Rulesets** (Settings → Rules → Rulesets) — it cannot be set by code in this repo. A repository can have several rulesets targeting the same branch at once; their rules simply combine, so this doesn't need to be the only ruleset covering `main`. After this pipeline has landed on `main` and run at least once (so GitHub knows the check name), do this once:

1. Repo **Settings → Rules → Rulesets → New ruleset → New branch ruleset**.
2. Name it (e.g. `main`) and set **Enforcement status** to **Active**.
3. Under **Target branches**, add the default branch.
4. Under **Rules**, enable **Require a pull request before merging**.
5. Also under **Rules**, enable **Require status checks to pass**, add the **`gatekeeper`** check as a required status check, and enable **Require branches to be up to date before merging**.
6. **Save changes.**

Require only `gatekeeper` — not the individual jobs behind it — so the pipeline's internal structure can change without a ruleset edit.

## Automated PR review (CodeRabbit)

Every pull request is also reviewed by [CodeRabbit](https://coderabbit.ai), an automated review bot. It's a second, independently-biased pass over each PR alongside the self-review Claude performs before opening it — this repo has no human co-reviewers during development, so without a bot every PR would reach the merge button having been read only by the same assistant that wrote it. CodeRabbit is free for public repositories with no PR cap, which is why it was chosen over the metered alternatives.

Its behavior is configured by `.coderabbit.yaml` at the repo root: auto-review is enabled for every PR opened or updated against `main`, regardless of author (every PR here is opened by Claude through the developer's own `gh` account, so an author filter would switch reviews off entirely), and its `path_instructions` point it at this repo's conventions in `CLAUDE.md` so it judges against those rather than generic defaults.

CodeRabbit only reviews bot-authored PRs, such as Renovate's, when an organization administrator has assigned a review seat to the bot. Without one it posts a "Review skipped" notice ("Bot user detected", or a bot without an assigned review seat). `finish-renovate-pr` detects either notice, skips its review loop, and has an Opus subagent review the pushed fix as the review of record, on top of its usual self-review.

CodeRabbit's review is **informational** — it is deliberately not wired in as a required status check. `gatekeeper` remains the only check branch protection requires; see "Requiring the gatekeeper check" above.

CodeRabbit also answers Claude's replies inside existing review threads, often minutes later, as a plain thread comment rather than a new review. Such a reply is unhandled work: `handle-pr-reviews` triages a reply saying a finding is not (yet) addressed, or asking a follow-up question, like a fresh finding. `implement`'s review loop wakes on it too, because its `wait-for-pr-review` wait also returns on a pending thread reply. Before the loop exits clean, it runs a 3-minute settle check (`wait-for-pr-review --thread-replies-only`), so a reply that lands just after the last handling pass is usually still handled. It is a bounded polling window, not a guarantee: a reply posted at its very end can be missed. The check guards clean exits only: a loop that stops on an ambiguous triage item skips it, and still reaches the `deploy-local` offer. A check that could not read the threads never counts as clean. A pure acknowledgement is resolved without a reply, so the exchange ends.

When a push gives CodeRabbit nothing to review, typically a merge of `main`, it reviews nothing and edits a "Review skipped" notice (no reviewable changes) into its rolling walkthrough comment instead. This is a different notice from the no-review-seat one above. `wait-for-pr-review` reports it as its own `reviewSkipped` outcome, and `implement`'s review loop reads it as "nothing new since the last handled review": it runs `handle-pr-reviews` once for anything still outstanding and then applies its usual exit check, rather than waiting out the 20-minute timeout or re-triggering a review. `handle-pr-reviews` exempts the notice like a clean completion.

### Serializing review activity across parallel sessions

CodeRabbit enforces a per-developer review rate limit shared across every PR in the repository. Several `implement` sessions running at once in different worktrees — the normal shape of unattended overnight work — would each open a PR and drive their own review loop, all competing for the same handful of reviews per hour, so every session crawls instead of one finishing quickly and the rest following.

A machine-wide FIFO lock serializes that, so one session at a time drives a review loop against the shared rate limit.

- **`implement`** Phase 6 takes it just before `gh pr create` (PR creation is itself what triggers the first review) and holds it until its review loop ends — through CodeRabbit rate limits of any length and review waits — temporarily releasing it only across a question that blocks on the developer. Right after taking it, Phase 6 merges the latest `main` into the branch again (verifying with `pnpm verify` if the merge brought anything in), because `main` often moves while a session waits its turn, and a PR opened behind `main` costs a later catch-up merge and extra review rounds.
- **`finish-renovate-pr`** takes it before pushing onto Renovate's branch and holds it through its review loop, under the same rules as `implement`. A PR that CodeRabbit is already known to skip does not queue for the lock, because pushing to it is not expected to trigger a review.
- **`handle-pr-reviews`** — a standalone run takes it only around its Phase 4 push, the one action in that skill that triggers a fresh review.
- **Waiting sessions** that cannot get it wait quietly, in the order they started waiting, and take their turn automatically.
- **Stale-holder reclaim** — a session that is killed without releasing the lock stops heartbeating, and the next waiting session reclaims it after 100 minutes. No manual intervention, which is what makes this safe to leave running overnight.
- **Stale-queue-ticket reclaim** — a session killed while only queued (not yet holding) is handled the same way: its own queue ticket goes stale on the same 100-minute clock and is dropped, so it cannot permanently block every session behind it.

Being rate-limited or waiting for a review is never a reason to release the lock. A question that blocks on the developer does release it (the developer may be away for hours), and the session rejoins the queue after the answer. A session that released the lock while merely waiting would hand it to the next session, which then shares the same few reviews, so no session finishes for a long time; holding it lets one session finish and the next start with a fresh allowance. Whenever a session re-acquires the lock after any wait — a question answered, a long queue, or a lost lock — any rate-limit expiry it noted earlier is stale, since other sessions have used reviews meanwhile: it reads the PR's current rate-limit state again rather than reusing the old time. One case holds the lock across a question to the developer: if `implement`'s `gh pr create` fails and the follow-up lookup of the PR fails too, the PR's existence is unknown, so it asks while still holding the lock, and other sessions then wait until it is released or reclaimed as stale after 100 minutes.

The lock is three `tools/dev-workflow-cli` subcommands over one gitignored JSON file in the main checkout — see [dev-workflow-cli's "Review lock usage"](dev-workflow-cli/index.md#review-lock-usage). It coordinates sessions on one machine only; nothing about it is shared through GitHub.

### Installing the CodeRabbit app (one-time, manual)

Like branch protection, this can't be configured by code in this repo — a GitHub App has to be installed through the browser. Do this once:

1. Go to the [CodeRabbit GitHub App](https://github.com/apps/coderabbitai) on the GitHub Marketplace and choose **Install** (or **Configure**, if it's already installed for your account).
2. Grant it access to this repository — either "All repositories" or "Only select repositories" with `blood-bowl-tracker` selected.
3. Sign in to the [CodeRabbit dashboard](https://app.coderabbit.ai) with the same GitHub account and confirm the repository is listed and enabled.
4. Confirm auto-review-on-PR-open is on. This is CodeRabbit's default, and `.coderabbit.yaml` sets it explicitly, so the committed config wins — no dashboard change should be needed.

Nothing else is required to _use_ the reviews: `implement`'s Phase 6 waits for the review after it opens a PR and drives it to completion through `handle-pr-reviews` automatically (see the `implement` section above). If the app is not installed, that wait simply times out after 20 minutes and asks you whether to keep waiting or skip ahead.

## How they fit together

Issues are the starting point for `implement`'s issue mode. They can be created manually (or through any other means) directly on GitHub as usual, or by a developer using the `write-issue` skill.

A typical cycle:

1. `implement` takes an issue to a PR.
2. The automated review bot reviews it and `implement` drives that feedback to completion through `handle-pr-reviews` before it finishes.
3. A human reviews what's left.
4. `handle-pr-reviews` addresses any further feedback.
5. The PR merges.
6. `wrap-up` verifies the merge and cleans up local state.

`code-hygiene`, `codebase-review` and `local-hygiene` run on their own schedule, whenever a developer chooses, unrelated to any specific feature PR:

- `code-hygiene` keeps the Node version current and the codebase free of dead code and lint/format drift.
- `codebase-review` files issues for the convention and documentation drift that no tool can fix on its own.
- `local-hygiene` clears stale local state (old plans, memories, worktrees, Docker leftovers) that `wrap-up` did not get to.

Renovate's own dependency PRs run on a third track, outside all of these:

- `finish-renovate-pr` picks up whichever of them got stuck and drives it to merge-ready.
- It reuses `handle-pr-reviews` (with `--skip-deploy-local`, offering `deploy-local` separately at the end) and `wrap-up` the same way an `implement` cycle does.
- It does so without opening a new PR or syncing `main` in, since Renovate's PR and branch already exist.

## Keeping skills current

When a change makes a skill under `.claude/skills/` stale or wrong (a number, a name, or a behavior it describes no longer matches), fix the skill in the same PR, like any other doc the change makes stale. Do not leave it as a PR comment for the developer to pick up later.

- **Who edits:** the controller session itself. A dispatched subagent refuses to edit skill files on authorization relayed from another agent, so subagents only read skills, for example as reviewers.
- **No prompt needed:** a correction to what a skill says is an ordinary fix, made without asking, because the PR is reviewed anyway.
- **Ask the developer directly:** with `AskUserQuestion`, never as a PR comment, when the edit changes what the workflow does (adds, removes or loosens a gate, a pause or an autonomy rule), when there is more than one reasonable way to correct it, or when the harness refuses the edit.

## Issue labels

Every issue, and every pull request opened by `implement`, carries at least one **kind label** — one or more of `feature`, `bug`, `development`, `internal`. (Renovate's own dependency PRs are the exception: they carry only a `renovate:*` label, see below.) `write-issue` and `implement` decide the kind label(s) by applying the tests below; this section is the reference they check against.

- **`feature`** — the change is visible to, or usable by, an end user of one of this repo's apps (e.g. the Discord bot). _Test: would a user of the app notice a difference, or be able to do something they couldn't before?_
- **`bug`** — existing end-user-visible behavior is currently wrong, and the issue is about restoring the intended behavior. _Test: is something an end user can see or use currently broken or incorrect?_
- **`development`** — internal developer tooling (`tools/`), automated tests, CI/build/deploy process, documentation, or Claude-skill / dev-workflow changes — work that is not part of the deployed application at all. _Test: is this dev-process work outside the deployed application — `tools/`, tests, CI, docs, or skills — rather than application code under `apps/` or the `packages/` that back them?_ Newness is not the test; whether the work is part of the deployed application is. The data importers are the one case where code under `tools/` can be `internal` or `bug` (see the worked examples).
- **`internal`** — the change is inside the deployed application (`apps/`, or the `packages/` that back it) but has no end-user-visible effect. _Test: is this application code that an end user's experience is entirely unaffected by (backend logic, internal refactor, internal data plumbing)?_
  - A `packages/` package that backs both the deployed application and a `tools/` CLI (e.g. `packages/db`, `packages/api-client`) is labeled by where the specific change lands, not by the package as a whole:
    - A change only a CLI tool exercises is `development`, except a change to how an importer gets data into the application, which is `internal`.
    - A change that changes application behavior (even invisibly) is `internal`.

More than one kind label may apply — e.g. a fix for an incorrect stat shown to users that also requires updating the import tooling that produced the bad data gets both `bug` (the user-visible stat was wrong) and `internal` (the importer that produced the data also needed fixing).

Worked examples:

- A linting or dev-tooling change with no end-user-visible behavior → `development`, **not** `feature`.
- A new Discord slash command → `feature`.
- A stat shown to users that was computing an incorrect value, now fixed → `bug`.
- A new CLI subcommand for a local-dev-only import tool → `development`.
- A refactor of internal skill or CLI code with no behavior change visible to app users → `development`.
- A refactor of `apps/discord-bot` internals (e.g. restructuring services, no behavior change) → `internal` — it's inside the deployed application.
- A refactor of `tools/import-bbl` internals (e.g. restructuring services, no behavior change) → `development` — import tooling is dev-process, not deployed to end users.
- A change to the behaviour of how an importer (`tools/import-*`, or the packages behind it) gets data into the application (e.g. how it resolves players) → `internal`, plus `bug` when a user-visible result is wrong — the importers produce the data the deployed app serves.

The remaining labels are **state or meta labels**. They are never chosen at issue-creation time and are not part of the kind-label decision:

- **`in progress`** — applied automatically by `implement` when it claims an issue to start work. It means the issue is actively being worked on, or already completed if the issue is closed; it is not removed when the issue closes.
- **`duplicate`** — applied by a human when closing an issue that duplicates another.
- **`wontfix`** — applied by a human when closing an issue with no intent to address it.
- **`renovate:minor`** / **`renovate:major`** / **`renovate:patch`** — applied automatically by the Renovate GitHub App to its own dependency-update PRs, by update type. Never applied manually.

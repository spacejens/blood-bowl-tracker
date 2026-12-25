---
name: finish-renovate-pr
description: Use when a Renovate dependency-update PR in the blood-bowl-tracker project is stuck — takes one Renovate PR number, investigates why it did not auto-merge (failing CI, a breaking change, or a bump configured to need manual review), makes whatever code changes the update needs, and pushes them back onto Renovate's own branch so the existing PR is updated in place
---

# finish-renovate-pr

Takes one stuck Renovate pull request and carries it to a mergeable state: investigating why it did not auto-merge, reviewing how the updated dependency is used in this codebase, making whatever code changes are needed, and pushing the fix back onto Renovate's own existing branch.

Renovate opens dependency-update PRs on its own, configured by `renovate.json5` at the repo root. Patch and minor updates from the npm and docker-compose managers automerge once CI passes, except `drizzle-orm` and `drizzle-kit`, which never automerge; everything else — major bumps, GitHub Actions updates, anything whose CI fails — sits open waiting for a human. This skill is the "go finish PR #NNN" entry point for one of those, chosen by the developer.

See [docs/development-workflow.md](../../../docs/development-workflow.md) for the human-readable explanation of how this fits with the other skills.

## Invocation

```
/finish-renovate-pr 544
```

Takes a **pull request** number, not an issue number — Renovate PRs have no linked issue. Exactly one PR per invocation: batch triage of several stuck Renovate PRs is deliberately out of scope.

## Relationship to implement

Like `code-hygiene`, this skill is built on top of `implement`'s phases rather than duplicating them — read `.claude/skills/implement/SKILL.md` and follow those phases, with the differences spelled out below. Two of its sections apply here verbatim and are not restated: **"Subagent dispatch discipline"** (every subagent's shell command carries a `cd <worktree-path> &&` prefix, and every reported commit is verified with `git log --oneline -1` / `git branch --show-current`) and **"Worktree isolation and shell commands"** (single-command invocations only; multi-statement blocks are refused).

Three things differ from every other `implement`-based skill:

1. It claims a **PR**, not an issue, and checks the worktree out on **Renovate's existing branch** rather than creating a new one.
2. It has no Specification or Planning phase. What needs fixing varies per dependency, so a single **Investigation** step (Phase 2) stands in for both.
3. It **does not open a PR**. Fixes are pushed onto Renovate's branch, updating the existing PR in place, so its number, its `renovate:<updateType>` label, and its review history all stay intact.

## Phases

Work through each phase in order. Transitions marked **Pause** wait for the developer's explicit confirmation; every other transition prints a brief status line and continues immediately.

---

### Phase 1: Setup & claiming

1. **Fetch the PR.**
   ```bash
   gh pr view <PR> --json number,title,body,headRefName,state,author,labels,url,assignees,statusCheckRollup
   ```
   Stop, reporting why, on any of these:
   - The command errors (the PR number does not exist).
   - `state` is not `OPEN` — report "PR #<PR> is not open (state: `<state>`). Nothing to do."
   - The PR was not opened by Renovate — report "PR #<PR> was not opened by Renovate — this skill only operates on Renovate PRs."

   **How to recognise Renovate:** `author.is_bot` must be `true` **and** `author.login`, lowercased, must be one of `app/renovate`, `renovate[bot]`, or `renovate`. The `gh` CLI prints `app/renovate` for this repo's Renovate app installation (verified against PRs #535, #543, #544); `renovate[bot]` is the login the same account has through other GitHub APIs, and bare `renovate` is what GraphQL returns. Accept all three rather than pinning to one — a single hard-coded spelling would reject every real Renovate PR the moment `gh` changes which one it surfaces.

   If `assignees` is non-empty and does not include the current `gh` user (`gh api user --jq .login`), report "PR #<PR> is already assigned to `<assignee login(s)>`. Stopping." and **stop** — the same claim guard `implement` applies to issues. If the `gh api user` call itself fails, report a one-line warning, skip the assignee comparison and step 2's assign/label, and continue to step 3.

   Record `headRefName`, `title`, `body`, `labels`, and `statusCheckRollup` — Phase 2 reads all of them.

2. **Claim it.** Before claiming, note from the `labels`/`assignees` recorded in step 1 whether `in progress` and `@me` were **already** present — the cleanup steps in Phase 2 step 6 remove only whichever of these this run itself added, so this run must know which that is:
   ```bash
   gh pr edit <PR> --add-assignee @me
   gh pr edit <PR> --add-label "in progress"
   ```
   Run these as two separate commands so a failure in one does not mask the other. Either failure is a one-line warning and the run **continues** — matching `implement`'s assign/label failure tolerance. Do not add a kind label (`feature`/`bug`/`development`/`internal`): a Renovate PR already carries its own `renovate:<updateType>` label, and this skill opens no PR that would need one.

3. **Create a worktree on Renovate's existing branch, then enter it.** This is a deliberate departure from `implement`'s Setup phase, which uses `superpowers:using-git-worktrees`' native `EnterWorktree` tool in its `name` mode — that mode only ever creates a *new* branch off the default branch, and this skill needs the worktree checked out on `headRefName` itself, because fixes must land on that exact branch to update the existing PR. So this skill does the `git worktree add` step itself first, using the plain git-worktree fallback path (`superpowers:using-git-worktrees` Step 1b):
   ```bash
   git fetch origin <headRefName>
   ```
   ```bash
   git worktree add --track -b <headRefName> .claude/worktrees/<worktree-dir> origin/<headRefName>
   ```
   `<worktree-dir>` is `headRefName` with every `/` replaced by `-` (e.g. branch `renovate/discordjs-rest-undici-8.x` → directory `.claude/worktrees/renovate-discordjs-rest-undici-8.x`) — a directory name cannot contain the slash, but the **branch name is never renamed or sanitized**. The sanitization applies to the worktree *directory* name only; this skill never renames the branch under any circumstances, because it must stay byte-for-byte what Renovate created for pushes to update the existing PR.

   If `headRefName` already exists as a local branch (a prior run of this skill on the same PR left the branch behind after its worktree was removed), `-b` fails with `fatal: a branch named '<headRefName>' already exists`. When that happens, do **not** blindly force-reset it — a prior run's Phase 3 may have committed a fix that a later step (e.g. a failed push) never got onto `origin`, and force-resetting would make those commits unreachable. Instead compare the local branch to `origin/<headRefName>` (already fetched by the `git fetch origin <headRefName>` above — no need to fetch again):
   ```bash
   git merge-base --is-ancestor <headRefName> origin/<headRefName> && echo LOCAL_NOT_AHEAD || echo LOCAL_AHEAD_OR_DIVERGED
   ```
   - **`LOCAL_NOT_AHEAD`** — every commit on the local branch is already on `origin` (the common case: the prior run pushed cleanly, or made no commits at all). Safe to bring it back in line: `git branch -f <headRefName> origin/<headRefName>`, then `git worktree add .claude/worktrees/<worktree-dir> <headRefName>`.
   - **`LOCAL_AHEAD_OR_DIVERGED`** — the local branch has commits `origin` doesn't. **Stop** and ask the developer via `AskUserQuestion` (single-select, two genuine options) how to proceed: **Discard the local commits** (proceed with the `LOCAL_NOT_AHEAD` steps above, force-resetting to `origin/<headRefName>`), or **Investigate manually** (stop the skill entirely — the developer inspects `git log <headRefName> ^origin/<headRefName>` themselves before deciding). Either way, this point is reached after step 2 already claimed the PR (assignee and/or `in progress` label). If the developer picks **Investigate manually**, leave that claim in place deliberately — it signals the PR is still being worked and prevents another run from starting on it mid-investigation — rather than cleaning it up the way the Phase 2 step 6 exits do for a PR that's genuinely done with this run.

   The full path just created, `.claude/worktrees/<worktree-dir>`, is what every later step means by `<worktree-path>`. Plain `git worktree add` does **not** move the session's cwd — it only creates the directory. So immediately call `EnterWorktree` in its `path` mode to enter the worktree that was just created:
   ```
   EnterWorktree(path: ".claude/worktrees/<worktree-dir>")
   ```
   `EnterWorktree`'s `path` parameter is documented as built for exactly this case — entering a worktree already created with plain `git worktree add` — and, unlike plain `git worktree add`, it actually moves the session's cwd into the worktree. **From this point on, every step in this skill runs from inside the worktree** — no further `cd <worktree-path> &&` prefixing is needed on top-level shell commands. (This is unrelated to the "Subagent dispatch discipline" convention referenced above: a dispatched subagent's shell session is separate from the controller's and still needs its own `cd <worktree-path> &&` prefix on every command in its dispatch prompt.)

   Verify before continuing:
   ```bash
   git branch --show-current
   ```
   Expected: exactly `headRefName`. Anything else — stop and report.

4. **Install and build**, so later steps do not fail on an unbuilt workspace dependency and so `tools/fs-utils-cli` exists as compiled output for step 5:
   ```bash
   pnpm install
   ```
   ```bash
   pnpm build
   ```
   A failure here is **expected and informative** on this skill's PRs, unlike on `implement`'s: the dependency bump under investigation is itself a plausible cause. Do not stop on it. Record the failure output verbatim — it is Phase 2's first and best evidence — and continue to step 5.

5. **Sync gitignored worktree files**, identical to `implement`'s Setup step 11 (issue mode). As well as the gitignored config files and data directories, this creates the `docs/plans` symlink back to the main checkout — creating `docs/plans` there first if it does not exist yet — so Phase 2's investigation summary is saved outside the worktree and survives its removal (this holds when the command is the one that creates the link; a worktree that already had its own `docs/plans` is left as-is, and files written there stay worktree-local):
   ```bash
   node tools/fs-utils-cli/dist/main.js sync-gitignored
   ```
   If `dist/main.js` is missing because step 4's build failed, build just that package first: `pnpm --filter @blood-bowl-tracker/fs-utils-cli run build`. Report the printed `copied`/`symlinked`/`skipped` counts in step 6's status line; a non-zero exit prints `{"error": "<message>"}` — report it and continue (a missing gitignored config does not block a dependency-bump investigation).

6. Print a brief status line — worktree path, branch, whether `pnpm install`/`pnpm build` succeeded, and the sync counts — then continue immediately into Phase 2.

---

### Phase 2: Investigation

Stands in for `implement`'s Specification (Phase 2) and Planning (Phase 3) phases. There is no brainstorming, no approval gate on a spec, and no enumerated task plan — a dependency bump is a single, already-decided change, and the only open question is what the codebase needs in order to accept it.

1. **Read what Renovate already told you.** Renovate's PR `body` (recorded in Phase 1) contains the update's old and new versions, links to the upstream release notes and changelog, and — for a major bump — its own breaking-change callout. Read it before anything else; it usually names the exact breaking change the failing test is hitting.

   The PR's `renovate:<updateType>` label (`renovate:major`, `renovate:minor`, `renovate:patch`, `renovate:pin`, `renovate:digest`, `renovate:rollback` — applied by `renovate.json5`'s labelling rule) tells you at a glance which class of update this is, and therefore how much scrutiny it deserves.

2. **Determine why it is stuck.** Read `statusCheckRollup` from Phase 1. Each CI check has `name`, `status`, `conclusion`, and `detailsUrl`. First set aside any `StatusContext` entry whose `context` is `renovate/stability-days` and whose `state` is `PENDING`: it is Renovate's release-age hold, not CI, and is judged separately under **Release-age status** below. Classify the remaining checks without it. Any other `StatusContext` entry has a `state` instead of `status`/`conclusion`: `SUCCESS` is green, `PENDING` or `EXPECTED` is running, and `FAILURE` or `ERROR` is a failure. There are three distinct cases, and they lead to different places:
   - **Some check's `conclusion` is an actual failure** (`FAILURE`, `TIMED_OUT`, `CANCELLED`, `ACTION_REQUIRED`, or any other conclusion that is not `SUCCESS`, `SKIPPED`, or `NEUTRAL`) — CI is failing. Treat the classification as a catch-all rather than an enumerated list: GitHub also reports `STALE` and `STARTUP_FAILURE`, and any future conclusion value not on the known-safe list belongs here too. Go to step 3.
   - **Some check is still queued or running** (`status` is not yet `COMPLETED`, so `conclusion` is `null`) — CI has not finished yet, it has not failed. Poll with `gh pr checks <PR> --watch`, which blocks until every check reaches a final state (not while a release-age status is pending; see **Waiting for CI around it** below), or re-check with plain `gh pr checks <PR>` at most a handful of times with a short pause between. If checks are still not final after a reasonable wait, stop waiting: report PR #<PR>'s current check status to the developer and do not guess further, rather than polling indefinitely. Once every check has a final conclusion, re-evaluate this step.
   - **Every check is `SUCCESS`** (a `SKIPPED` or `NEUTRAL` conclusion counts as non-blocking here too) — CI is green and nothing is broken; the PR simply is not eligible for automerge. `renovate.json5` automerges only `matchManagers: ['npm', 'docker-compose']` + `matchUpdateTypes: ['patch', 'minor']`, and never `drizzle-orm`/`drizzle-kit` (their rule comes later and sets `automerge: false`), so a green major bump, a green drizzle bump and any GitHub Actions update sit here by design, waiting for a human. Skip step 3, do a light version of step 4 (enough to say what the update touches), and expect the **No code changes needed** outcome in step 6.

   `pnpm build` failing locally in Phase 1 step 4 counts as evidence alongside CI, not instead of it — it is often the same failure, seen sooner.

   **Release-age status.** A pending `renovate/stability-days` means Renovate is holding the update until the new version reaches the `minimumReleaseAge` in `renovate.json5` (1 day; 7 days for npm majors). It does not stop the rest of the investigation: failing CI is still handled as above. Find the new version's release date in the package registry or on the upstream release page (a grouped update can mix limits, so judge each of its updates by its own release date and `minimumReleaseAge`; the hold ends only when the last of them has passed, and one update that can never pass makes the whole group so). Prefer the registry: Renovate measures the age from its own datasource's release timestamp, so a date found only on an upstream page may be one it cannot see, which makes the case **Overdue or unclear** (for a GitHub action, GitHub's own releases and tags are that datasource). Then decide which of these applies:
   - **Waiting will help** — there is a release date and the minimum age has not passed yet, or passed less than a day ago and Renovate has not updated the status since. Report when it passes (or passed). Do not poll for it.
   - **Can never pass** — the update has no release date by nature, typically a digest-only one (`renovate:digest`). Say so and look for a fix:
     1. Prefer making the dependency reference one that gets dated releases. For a GitHub action, that is a full version label such as `# v7.2.0`, with the SHA that release tag points at (PR #1573 is an example). This is a **Mechanical fix found** in step 6.
     2. If no such reference exists, change nothing on your own; step 6 asks the developer.
   - **Overdue or unclear** — the minimum age passed more than a day ago and the status is still pending, or no release date could be established for an update that should have one. Report it as stuck, with what was checked, and do not claim that it will or will never pass.

   **Waiting for CI around it.** While this status is pending, never use `gh pr checks <PR> --watch`, here or in Phase 4: it would block on the status. Run plain `gh pr checks <PR>` repeatedly, with a short pause between, until every other check is final, keeping whatever time limit that wait already has. Plain `gh pr checks` exits non-zero while anything is pending (8) or has failed (1), so read its list rather than its exit code. The pending status alone is not a CI failure.

   **After a push.** A commit status belongs to one commit, and Renovate does not set it again on a branch carrying commits it did not author. Once this skill pushes, the status disappears and GitHub may call the PR mergeable although the hold still applies. Keep this step's verdict, and any answer from step 6, for the final report.

3. **Pull the failing job's logs.** Existing `gh` commands cover this completely; no repo tooling is needed. List the checks and their state:
   ```bash
   gh pr checks <PR>
   ```
   Then take the failing check's `detailsUrl` from `statusCheckRollup` — it has the form `https://github.com/<owner>/<repo>/actions/runs/<run-id>/job/<job-id>` — and read only the failing steps of that run:
   ```bash
   gh run view <run-id> --log-failed
   ```
   `<run-id>` is the number after `/runs/` in that URL. This repo's CI (`.github/workflows/ci.yml`) runs `lint`, `typecheck`, `test`, `format`, `docker-build`, `schemaspy-build`, `migration-changes`, and `migration-check` as separate jobs behind a `gatekeeper` job, so the failing job's *name* already narrows what broke before you read a single log line. Ignore a `gatekeeper` failure on its own — it only aggregates the other jobs.

   If the logs are inconclusive, reproduce locally in the worktree — the dependency is already installed there by Phase 1:
   ```bash
   pnpm verify
   ```

4. **Read how the codebase uses the dependency.** Grep for the package's imports and for the specific APIs the changelog flags as changed — the point is to judge the *size* of the fix, not to start making it:
   ```bash
   grep -rn "<package-name>" --include=package.json --exclude-dir=node_modules .
   ```
   ```bash
   grep -rn "from '<package-name>" --include="*.ts" --exclude-dir=node_modules apps packages tools
   ```
   For a transitive dependency (Renovate titles these `update dependency <parent>><child>`, e.g. `@discordjs/rest>undici`) there will usually be **no direct import at all** — the update reaches this repo only through its parent package, and the fix, if any, is a change to how the parent is used or a bump of the parent itself.

   A large repo-wide sweep is better delegated: dispatch a read-only `Explore` agent scoped to the affected package(s), per `implement`'s "Subagent dispatch discipline" (every shell command in the dispatch prompt prefixed with `cd <worktree-path> &&`).

5. **Write the investigation summary.** `<summary-filename>` is `<YYYY-MM-DD>-renovate-pr-<PR>-investigation` (no extension) — e.g. `2026-08-23-renovate-pr-544-investigation`. Save it to `docs/plans/<summary-filename>.md`. Cover four things: what the update changes (old → new version, and the breaking change if any), why the PR is stuck, what fix is planned (or that none is needed), and which files it will touch.

   **Do not use the Write tool for this** — in a worktree `docs/plans` is a symlink to the main checkout, and the Write tool refuses to write through it. Use the `write-file` subcommand, exactly as `implement`'s Phases 2 and 3 do:
   ```bash
   node tools/fs-utils-cli/dist/main.js write-file docs/plans/<summary-filename>.md <<'SUMMARYEOF'
   ...full summary markdown...
   SUMMARYEOF
   ```
   It prints `{"written": "...", "bytes": N}`. If `dist/main.js` is missing, build it with `pnpm --filter @blood-bowl-tracker/fs-utils-cli run build`; if the heredoc form is refused in this session, write the content to a plain file first and pipe it in (`cat <file> | node tools/fs-utils-cli/dist/main.js write-file <path>`). Then confirm the save actually landed:
   ```bash
   test -s "docs/plans/<summary-filename>.md"
   ```

   This summary is a working note — context for Phase 3 and a record for the developer. It is **not** an approval gate: unlike `implement`'s spec, nothing pauses on it.

6. **Branch on what was found.** If step 2 found a release-age status that can never pass and no dated reference to switch to, first **Pause** and ask the developer via `AskUserQuestion` (single-select, two genuine options): **Merge by hand** after reviewing the update, or **Change `renovate.json5`** so the gate does not apply to this dependency. Loosening the gate is the developer's decision, and this skill does not edit that file (see "Out of scope"), so report the second choice as a separate change to make. Record the answer for the final report, then continue with whichever outcome below applies to the rest of the investigation.

   - **No code changes needed** — CI is green and the PR is only awaiting manual review (the common case for a non-npm minor or major bump), or only the release-age status from step 2 holds it, or the failure turns out to be unrelated or flaky and a re-run would clear it. Confirm the checks are currently green, apart from a pending release-age status:
     ```bash
     gh pr checks <PR>
     ```
     Then check whether GitHub actually considers the PR mergeable — a green CI run doesn't mean the branch is still mergeable into `main`, and this skill deliberately never syncs `main` into Renovate's branch (see Phase 4's Integration section):
     ```bash
     gh pr view <PR> --json mergeable,mergeStateStatus,isDraft
     ```
     If `isDraft` is `true`, or `mergeable` is `CONFLICTING`, or `mergeStateStatus` is `DIRTY`/`BEHIND`/`BLOCKED`/`UNSTABLE`, report PR #<PR> as **blocked on a stale, conflicting, or otherwise non-ready branch** instead of ready — name the reported status (or that it's a draft), and note that only the developer (or a future run of this skill, if a new commit is needed) can resolve it, since this skill does not merge `main` in on its own. `BLOCKED` and `UNSTABLE` both mean GitHub itself won't allow the merge yet — required reviews/checks pending, or a non-passing status check — so they block the same as a conflict, even when `mergeable` reports `MERGEABLE`. (`UNSTABLE` strictly means a non-passing status that is not necessarily required, so a PR held only by the release-age status can still be merged by hand; say so when reporting it.) **Exception:** when `mergeStateStatus` is `UNSTABLE`, a release-age status is pending, every other check is green, and neither `isDraft` nor `CONFLICTING` applies, the release-age status is the explanation. Report the PR as **held by Renovate's release-age check** instead of the generic "blocked": say when it will pass, that it never will (with the developer's answer from the start of this step), or that it is stuck and what was checked. In every other case with a release-age status pending, always report its verdict whatever the mergeability result: alongside the blocking state (a stale branch is often `BEHIND` as well), and also when the result is non-blocking, such as `UNKNOWN`, where the PR is reported as held rather than ready. Otherwise (`mergeable: MERGEABLE` with `mergeStateStatus` `CLEAN`/`HAS_HOOKS`, or `mergeStateStatus: UNKNOWN` — GitHub hasn't finished computing it yet, treat that as non-blocking rather than waiting on it) continue as below. In either case, report that PR #<PR> is ready for human review as-is (or blocked or held, per the check above), summarising what the update changes and what you checked, and **stop**. Skip Phase 3 and Phase 4 entirely — with no new commits there is no diff for self-review to read and nothing new for the review loop's bot to review, so running either would only add noise to Renovate's PR. Say plainly in the report that nothing was pushed. Since no work is in flight, clean up what Phase 1 claimed: remove the `in progress` label and/or the `@me` assignee **only if this run's Phase 1 step 2 added them** (`gh pr edit <PR> --remove-label "in progress"` and/or `gh pr edit <PR> --remove-assignee @me`, whichever this run added — leave alone whichever was already present before this run started) and remove the now-unneeded worktree — use the `wrap-up` skill, or do it manually in two steps: first `ExitWorktree(action: "keep")` to return the session to the main checkout (this skill's steps normally run from inside the worktree per Phase 1 step 3, and `keep` is the only mechanism that can move the session back for a worktree entered via `path` — **do not** use `ExitWorktree(action: "remove")` here, it explicitly refuses to remove a worktree entered this way), then, now back in the main checkout, run `git worktree remove <worktree-path>`.
   - **Mechanical fix found** — the change is a renamed API, a moved import, a changed option name, a type-only adjustment, an updated test expectation, a matching bump of a sibling package, or a dependency reference changed to one with dated releases (step 2). Continue to Phase 3.
   - **Fix is not mechanical** — it needs a substantial refactor or a product/architecture judgment call. **Pause** (mirroring `code-hygiene`'s Node-task escalation): report what the update breaks, what a fix would involve, and what is already known, then ask the developer via `AskUserQuestion` (single-select, three genuine options — per `CLAUDE.md`'s convention, do not add a free-text or chat option, and do not invent a fourth):
     - **Proceed anyway** — continue to Phase 3 despite the larger scope.
     - **Leave the PR as-is** — stop here. Nothing is pushed; the PR stays open with its findings reported. Since no work is in flight, clean up what Phase 1 claimed: remove the `in progress` label and/or the `@me` assignee **only if this run's Phase 1 step 2 added them** (`gh pr edit <PR> --remove-label "in progress"` and/or `gh pr edit <PR> --remove-assignee @me`, whichever this run added — leave alone whichever was already present before this run started) and remove the now-unneeded worktree — use the `wrap-up` skill, or do it manually in two steps: first `ExitWorktree(action: "keep")` to return the session to the main checkout (this skill's steps normally run from inside the worktree per Phase 1 step 3, and `keep` is the only mechanism that can move the session back for a worktree entered via `path` — **do not** use `ExitWorktree(action: "remove")` here, it explicitly refuses to remove a worktree entered this way), then, now back in the main checkout, run `git worktree remove <worktree-path>`.
     - **Hand off to `implement`** — stop here, and file a follow-up issue describing the migration work so it can be picked up as a normal `/implement` cycle. Since no work is in flight on this PR, clean up what Phase 1 claimed: remove the `in progress` label and/or the `@me` assignee **only if this run's Phase 1 step 2 added them** (`gh pr edit <PR> --remove-label "in progress"` and/or `gh pr edit <PR> --remove-assignee @me`, whichever this run added — leave alone whichever was already present before this run started) and remove the now-unneeded worktree — use the `wrap-up` skill, or do it manually in two steps: first `ExitWorktree(action: "keep")` to return the session to the main checkout (this skill's steps normally run from inside the worktree per Phase 1 step 3, and `keep` is the only mechanism that can move the session back for a worktree entered via `path` — **do not** use `ExitWorktree(action: "remove")` here, it explicitly refuses to remove a worktree entered this way), then, now back in the main checkout, run `git worktree remove <worktree-path>`.

---

### Phase 3: Development

Runs only when Phase 2 ended in **Mechanical fix found** (or when the developer chose **Proceed anyway** at its escalation).

Follow `implement`'s Phase 4 discipline, with Phase 2's investigation summary standing in for its plan file:

- **Docs first** — if the fix introduces a new concept or constraint (rare for a dependency bump, but a changed runtime requirement or a new config flag qualifies), update the relevant spec under `docs/` per `docs/spec-conventions.md`.
- **Test first** — **REQUIRED SUB-SKILL:** Use `superpowers:test-driven-development`. When the bump broke an existing test, that test *is* the failing test; confirm it fails for the reason the changelog predicts before changing anything, rather than adjusting it to whatever the new version happens to return.
- **Implement** the fix.
- **Debug** — **REQUIRED SUB-SKILL:** Use `superpowers:systematic-debugging` on any unexpected failure.
- **Verify** — **REQUIRED SUB-SKILL:** Use `superpowers:verification-before-completion` before calling the change done.
- **Docs and deployment sync** — if the change makes anything under `docs/` or `.claude/skills/` stale, or changes what `Dockerfile`/`docker-compose.yml` need to know, update those now. Skill edits are made by this controller session, never a dispatched subagent (see "Keeping skills current" in `docs/development-workflow.md`).
- **Commit** one logical change at a time, then run `pnpm verify` from the repo root if that commit's diff touched anything under `apps/`, `packages/`, or `tools/`; if it touched only `.claude/` or `docs/`, skip it and note why — `implement`'s Phase 4 step 5 rule, unchanged. **One addition specific to this skill:** a commit touching the root `package.json`, `pnpm-lock.yaml`, or `pnpm-workspace.yaml` always runs `pnpm verify`, regardless of whether it also touches `apps/`/`packages/`/`tools/` — this skill's most common diff is exactly a root manifest/lockfile change from bumping or re-resolving a dependency, and that is precisely the change most worth verifying.

Typically this is a single commit: "make the code changes this dependency bump needs." **Never amend, rebase, or force-push Renovate's existing commit** — add your own commits on top of it. Rewriting Renovate's commit would force-push the PR's branch and destroy the correspondence between the PR's review history and its diff.

Print a brief status line — what was fixed and whether `pnpm verify` is green (or was skipped and why) — then continue immediately into Phase 4.

---

### Phase 4: Self-review & Integration

#### Self-review

Identical to `implement`'s Phase 5, with no changes:

1. **REQUIRED SUB-SKILL:** Use `superpowers:requesting-code-review`, scoped to the commits made in Phase 3 — Renovate's own manifest/lockfile commit is the input to this work, not part of the diff under review.
2. Fix every Critical and Important finding and re-run `pnpm verify`; repeat until the review is clean (no unresolved Critical or Important findings, all tests passing).
3. Once clean, resolve each remaining Minor finding as exactly one of **Fix**, **Drop**, or **Question**, exactly as `implement`'s Phase 5 step 4 describes — defaulting to Fix, applying all Fixes first, then re-checking each recorded Question's file and line against the post-Fix state. Carry the pending-questions list forward into Integration.

#### Integration

The main departure from `implement`'s Phase 6. **There is no `main`-sync merge step and no `gh pr create`** — the PR already exists, and merging `main` into Renovate's branch would put commits on it that Renovate never made and that the developer did not ask for. Leave the branch exactly as far behind `main` as Renovate left it; GitHub's merge button handles the rest.

1. **Pre-push check — no stray work in the main checkout.** Unchanged from `implement`'s Phase 6 step 2 — it guards against a dropped `cd` prefix regardless of how the branch came to exist. This depends on `tools/dev-workflow-cli` already being built — Phase 1 step 4's `pnpm build` builds it, so no separate build command is normally needed here; if that build failed, build just this package first: `pnpm --filter @blood-bowl-tracker/dev-workflow-cli... run build`.
   ```bash
   node tools/dev-workflow-cli/dist/main.js check-main-stray
   ```
   `{"isWorktree": false}` means work is happening in place — skip the rest of this step. Otherwise triage each entry in `uncommittedFiles` and `strayCommits` exactly as `implement` describes: anything already present on this branch is safe to clean up on the main checkout (resolve its path with `node tools/dev-workflow-cli/dist/main.js resolve-main-root`), and anything whose provenance is unclear is **never** auto-discarded — surface it and ask the developer via `AskUserQuestion`.

2. **Check for a CodeRabbit skip notice, then acquire the review lock and capture the push watermark.** First find out whether CodeRabbit will review this PR at all:
   ```bash
   node tools/dev-workflow-cli/dist/main.js check-coderabbit-activity <PR>
   ```
   - **`"noReviewSeat": true`** — CodeRabbit skipped this bot-authored PR ("Bot user detected", or "a bot without an assigned CodeRabbit review seat") and is not expected to review the push either. **Take no lock** and skip the rest of this step: no watermark or heartbeat is needed. Push (step 3), post any pending questions (step 4), then go straight to **Opus review** in step 5.
   - **`"noReviewSeat": false`** — continue with the rest of this step.
   - **The command fails** (non-zero exit, `{"error": ...}` on stderr, unparseable output) — print a one-line warning and continue with the rest of this step.

   Step 3's push onto Renovate's branch is what triggers a fresh CodeRabbit review, and CodeRabbit's review rate limit is shared across every PR and every session on this machine — so parallel sessions must not push at the same time. Take the machine-wide review lock here and hold it through the end of step 5's review loop, so exactly one session drives a review loop at a time and the rest wait their turn in the order they started waiting. This mirrors `implement`'s Phase 6 step 3, which acquires the lock immediately before its own review-triggering action; see `docs/development-workflow.md`'s "Serializing review activity across parallel sessions". Step 1 above deliberately ran unlocked — the stray-work check triggers no review and can wait indefinitely on a developer's answer.

   The holder id is `headRefName`, recorded in Phase 1 step 1 — substituted literally into every lock command in this phase, since none of them share a shell session. It matches `handle-pr-reviews`' own `$HEAD_REF` convention and `implement`'s branch-name holder id; the worktree is checked out on Renovate's branch, so all three are the same value.

   ```bash
   node tools/dev-workflow-cli/dist/main.js acquire-review-lock <headRefName>
   ```
   The command enqueues this session and polls internally until it reaches the front of the queue and the lock is free — or until the current holder's heartbeat goes stale, which reclaims a lock left behind by a killed session. It has no timeout by default. Run it via `Bash` with `run_in_background: true`, for the same reason step 5a's wait is backgrounded: it produces exactly one result at exit and can easily outlive a foreground `Bash` call's cap. Wait for the harness's own completion notification, then read the printed `{"acquired": true, "waitedMs": <n>}` and report a one-line status from `waitedMs` — either that the lock was free, or how long this session waited behind others. Same handling as `implement`'s Phase 6 step 3, condensed here rather than restated in full.

   If `dist/main.js` is missing, build it first — Phase 1 step 4's `pnpm build` already builds it, so this is only needed if that build failed:
   ```bash
   pnpm --filter @blood-bowl-tracker/dev-workflow-cli... run build
   ```

   **If the command fails outright** — a non-zero exit, or output that will not parse — first check whether the printed error JSON contains `"dispatchSucceeded": true`. If it does, the lock *was* actually taken on disk before whatever failed afterwards. The CLI already attempts its own release for that case; make one more attempt here as an independent safety net:
   ```bash
   node tools/dev-workflow-cli/dist/main.js release-review-lock <headRefName>
   ```
   Ignore its outcome entirely — `{"released": false}` simply means the CLI's own cleanup got there first, which is the normal case, and a non-zero exit here needs no second warning. If the field is absent — missing, or output that will not parse at all — nothing was ever acquired, so skip this extra release.

   Then, either way, print a one-line warning that the review lock could not be taken and **continue anyway, unlocked**: skip every heartbeat and re-acquire call for the rest of Phase 4, but keep the release calls in **After the loop** and **Opus review**, because a `handle-pr-reviews` run can take the lock itself. A lock that cannot be coordinated costs some extra rate-limit contention, which is the thing this reduces rather than guarantees, and it must never block real work.

   Then capture the push watermark, immediately *before* pushing — the review loop below needs it:
   ```bash
   date +%s
   ```
   Record the printed epoch. **This is where this skill differs from `implement`'s first-iteration watermark**, which anchors to the PR's `createdAt`. That anchor is correct there because the PR is brand new; here the PR may be weeks old and already carry CodeRabbit reviews of Renovate's original commit, and using `createdAt` would make the very first wait match one of those stale reviews instantly. Capturing the epoch just before the push is the equivalent "nothing before this counts" line for a pre-existing PR, and capturing it *before* rather than after the push closes the race where a fast bot review lands while `git push` is still returning.

3. **Push onto Renovate's branch.**
   ```bash
   git push origin <headRefName>
   ```
   If this command fails (a non-zero exit — a rejected non-fast-forward push, a permissions error, a network failure), release the review lock if step 2 took it (`node tools/dev-workflow-cli/dist/main.js release-review-lock <headRefName>`; a non-zero exit here is a one-line warning, never a stop) before reporting, then **stop immediately**: report the failure verbatim and do not proceed to step 4's question-posting, step 5's review loop, or step 6's `deploy-local` offer. None of those make sense against a PR that still doesn't have this run's fix — the commits exist locally in the worktree, so nothing is lost, but reporting success or continuing as if the push landed would be actively misleading. Releasing here matters because this is the one exit path between the step 2 acquire and step 5's loop — every other queued session must not wait behind a dead holder for a failed push that will never reach the loop.

   Once the push succeeds: this updates the existing PR in place. No new PR is created and no PR body is edited — the PR keeps its number, its `renovate:<updateType>` label, its assignee, and its full review history.

   **Tell the developer, once, in the status line for this step:** Renovate treats a branch carrying commits it did not author as manually edited, and stops rebasing or updating it on its own. Renovate's PR body offers a "check this box to rebase/retry" checkbox — **ticking it after this push discards these commits**, because Renovate rebuilds the branch from scratch. The developer should merge the PR rather than ask Renovate to retry it.

4. **Post pending self-review questions, if any.** If the Self-review step's pending-questions list is empty, skip this step entirely and silently — the common case. Otherwise build a JSON array of `{ "file": "<repo-relative path>", "line": <integer>, "body": "<question text>" }` objects (do **not** prepend `**Comment by Claude**` — the subcommand does that itself) and post them with one command:
   ```bash
   node tools/dev-workflow-cli/dist/main.js post-review-questions <PR> <<'QUESTIONSEOF'
   [
     { "file": "path/to/file.ts", "line": 42, "body": "..." }
   ]
   QUESTIONSEOF
   ```
   Report from its printed `posted`/`failed` arrays how many went inline, how many went top-level, and how many failed (naming each failure's file, line, and error). Any failure here is a one-line warning and never a stop — the push already landed regardless.

5. **Automated review loop.** If step 2 found a skip notice, go straight to **Opus review** below. Otherwise: run `implement`'s Phase 6 step 5 loop unchanged — it already works against any open PR by number, whoever opened it. In short: capture the developer's login once (`gh api user --jq .login`; if it fails, release the review lock taken in step 2 with `node tools/dev-workflow-cli/dist/main.js release-review-lock <headRefName>`, then skip the loop with a one-line warning and go to step 6 (but first run the CodeRabbit skip check below, which needs no login: on a skipped PR go to **Opus review** instead) — as `implement` does for this same failure, minus its mergeability sync, since there is no reason to keep another queued session waiting behind a loop that is not going to run), then repeat for at most **10 iterations**.

   **The loop heartbeats the review lock**, exactly as `implement`'s Phase 6 step 5 describes — `node tools/dev-workflow-cli/dist/main.js heartbeat-review-lock <headRefName>` at the top of each iteration before step (a)'s wait, immediately after that wait returns, and immediately before and after each step (c) `handle-pr-reviews` dispatch — including its `{"ok": false, "reason": "not the current holder"}` handling (stop before anything else that would trigger a review, re-run step 2's `acquire-review-lock <headRefName>` backgrounded the same way, apply `implement`'s **Stale rate-limit data after a (re-)acquire.** rule, then continue from the checkpoint that failed) and its one documented exception (when the just-completed step (c) dispatch stopped on an ambiguous item it already released the lock itself, so the following `{"ok": false}` is expected and needs no re-acquire — go straight to step (d)'s exit check). Read the mechanics there rather than restating them, consistent with how this step already treats sub-steps (a)–(d).

   Record how the loop ends — step 8's final report names this outcome rather than assuming a bot pass always completed:
   - **Clean** — a `handle-pr-reviews` run reported "No unhandled review comments or failing CI checks found." A completed independent bot pass.
   - **Handled without code changes** — a `handle-pr-reviews` run completed a full triage pass (per its own Phase 7 summary) but pushed no fix commits, because every outstanding item was a question it answered or a suggestion it rejected — this is the third exit condition step (d) below and `implement`'s own exit check both name alongside the clean verdict and the ambiguous-item stop. Also a completed independent bot pass: everything the bot raised was addressed, just none of it needed a code change.
   - **Opus review** — CodeRabbit posted a skip notice for this bot-authored PR, so an Opus subagent reviewed it instead. No bot pass happened.
   - **Skipped** — the `gh api user` call above failed, so the loop never ran at all. No bot pass happened.
   - **Timed out and skipped** — the developer chose to skip ahead after a wait timeout (step (b) below). No bot pass completed for the latest push.
   - **Iteration cap reached** — all 10 iterations ran without reaching a clean verdict (e.g. CodeRabbit stayed mid-review, or kept surfacing new findings each pass). A bot pass may have partially run, but did not conclude clean.
   - **Ambiguous item surfaced** — a `handle-pr-reviews` run stopped mid-triage on an item needing developer judgment. The loop exited before a clean verdict.

   **Before the first iteration — skipped or silent PR.** Renovate opens these PRs under a bot account, and CodeRabbit does not reliably auto-review bot-opened PRs — on PR #634 it never engaged with the PR at all, for its entire lifetime, and the loop burned its full 20-minute timeout for nothing. Run the check again after the push, before the loop's first wait, because a skip notice can appear only once the push lands:
   ```bash
   node tools/dev-workflow-cli/dist/main.js check-coderabbit-activity <PR>
   ```
   - **The command fails** (non-zero exit, `{"error": ...}` on stderr, unparseable output) — print a one-line warning and run the loop below exactly as it runs today, with no proactive trigger. Warn-and-continue, like this skill's other coordination failures (assignee/label): the worst case is one wasted 20-minute wait, which is the status quo, not a regression.
   - **`"noReviewSeat": true`** (checked first, whatever `hasActivity` says) — CodeRabbit skipped the PR. **Do not run the loop, wait, or post a trigger**: go to **Opus review** below.
   - **`{"hasActivity": false}`** — CodeRabbit has never posted a comment or review on this PR, so waiting for an automatic review would wait forever. Add `--trigger-after=<watermark-epoch>` to the **first** iteration's `wait-for-pr-review` call only, passing the same step 2 watermark epoch that call already uses as its `<watermark-epoch>` argument. That instant is already at or before "now" by the time the loop starts, so the very first poll posts the `@coderabbitai review` comment immediately rather than idling through a wasted interval, then keeps polling. Do **not** adjust `--timeout-ms`: the default 20-minute window already covers "trigger immediately, then wait a normal review window".
   - **`{"hasActivity": true}`** — no change; the first call runs exactly as described below, with no `--trigger-after`. This is the common case for a Renovate PR that *was* reviewed but is stuck for another reason (failing CI, a needs-manual-review bump), and for a PR where an earlier run already triggered a review.

   This affects the first iteration only. Every later iteration's watermark already derives from a found review's own `submittedAt`, so once CodeRabbit has engaged — from this trigger or naturally — the existing watermark-advancement logic below takes over unmodified, and no later iteration ever passes `--trigger-after`.

   a. Wait for a non-author review with a single backgrounded command:
   ```bash
   node tools/dev-workflow-cli/dist/main.js wait-for-pr-review <PR> <developer-login> <watermark-epoch> --exclude-review-id=<previous-review-id>
   ```
   The **first** iteration's `<watermark-epoch>` is the epoch captured in step 2 above — not the PR's `createdAt` — and omits `--exclude-review-id` entirely (there is nothing to exclude yet); it additionally passes `--trigger-after=<watermark-epoch>` (that same epoch) when, and only when, the pre-loop check above reported `{"hasActivity": false}`. Every later iteration uses the previous iteration's found `review.submittedAt` converted to epoch seconds, and passes that review's `id` as `--exclude-review-id`. Run it with `run_in_background: true` and branch on the JSON it prints at exit; never use `ScheduleWakeup` for this wait.

   b. Before acting on a `{"found": false, ...}` result, run `check-coderabbit-activity <PR>` again: `"noReviewSeat": true` means going to **Opus review** instead, and a failed check is a one-line warning. Otherwise handle `{"found": false, ...}` results exactly as `implement`'s Phase 6 steps (b), (b2), and (b3) describe — timeout, CodeRabbit rate-limit, and comment-update-failure respectively, including their retry commands, their watermark-advancement rules, and which of them Pause (only (b) and (b3)) versus continue automatically. None of that behavior changes here; do not restate or re-derive it, read it there. **One exception:** omit `--trigger-merge-main` from (b2)'s retry command and from the triggered re-read of `implement`'s **Stale rate-limit data after a (re-)acquire.** rule. That flag makes the retrigger a merge of `main` plus a `git push`, and merging `main` into Renovate's own branch is wrong (see this skill's rule against it); here the retrigger stays the `@coderabbitai review` comment. For the same reason, skip (b2)'s syncs with `main`: the one during the pre-wait feedback handling, and the **Merge conflict** bullet, which cannot occur without the flag. Likewise skip `implement`'s post-loop "Before releasing the lock, make sure the PR does not conflict with `main`" check entirely, including on the login-failure path: this skill never syncs `main`, and step 7 below reports a conflicting PR as blocked instead.

      **Their review-lock handling applies here too**, since this skill holds a lock from step 2 onward: follow `implement`'s Phase 6 step 3 **Review lock principle.** Being rate-limited or waiting for a review is never a reason to release the lock. A question that blocks on the developer does release it (the developer may be away for hours), and the session rejoins the queue after the answer. So (b2) waits out any rate limit automatically while holding the lock, however long it is. Long waits keep the lock fresh the way `implement`'s (b2) **Keep the lock fresh while waiting for the trigger.** paragraph describes: idle in segments with a heartbeat after each. The (b) and (b3) Pauses release it immediately before presenting their `AskUserQuestion` (`node tools/dev-workflow-cli/dist/main.js release-review-lock <headRefName>`, retried once if it does not confirm `{"released": true}`, then warn-and-ask-anyway), and re-acquire it (step 2's `acquire-review-lock <headRefName>`, backgrounded the same way, rejoining the back of the queue) when the developer chooses to continue: **Keep waiting** in (b), **Retry (re-trigger a review)** in (b3). After that re-acquire, apply `implement`'s **Stale rate-limit data after a (re-)acquire.** rule: any rate-limit expiry recorded earlier is stale and is re-read from the PR's current state. A **Skip the review loop** choice leaves the lock released, and the after-the-loop release below then prints `{"released": false}`, which is a normal no-op. Substitute `<headRefName>` wherever those steps say `<holder-id>`.

   c. **REQUIRED SUB-SKILL:** Use `handle-pr-reviews`, targeting this PR by number and always passing `--skip-deploy-local` (`/handle-pr-reviews <PR> --skip-deploy-local`) — the flag keeps its `deploy-local` hand-off from stalling this unattended loop; step 6 below makes that offer once instead.

   Handle a `{"found": false, "threadReply": true, ...}` result exactly as `implement`'s (a) describes: go straight to (c), keep the previous watermark and `--exclude-review-id`, and pass the recorded reply's `id` as `--exclude-thread-reply-id` on later waits that carry no `--trigger-after`. The first iteration's wait with `--trigger-after` never returns it.

   d. Apply `implement`'s exit check, settle check included, with one difference: while a `renovate/stability-days` status is pending, its CI check polls as Phase 2 step 2's **Waiting for CI around it** describes instead of using `--watch`, with the same time limit, the same wait for `gatekeeper` to appear, and the review lock heartbeated before, at least every 10 minutes during, and after the wait. That status alone does not make the exit unclean. Leave the loop early on "No unhandled review comments or failing CI checks found", on a stop for an ambiguous item, or on a Phase 7 summary reporting that no fix commits were pushed. A "still in progress" report is **not** an exit condition — start the next iteration.

   **Opus review** — the review of record whenever CodeRabbit skips a Renovate PR. Do not ask the developer first.
   1. If this session holds the review lock, release it (`node tools/dev-workflow-cli/dist/main.js release-review-lock <headRefName>`; if it does not print `{"released": true}`, retry it once, then print a one-line warning and continue). This review uses no CodeRabbit quota. When step 2 found the skip notice, no lock was taken and there is nothing to release.
   2. Dispatch a `general-purpose` subagent with `model: "opus"`, following "Subagent dispatch discipline". Brief it to review `git diff origin/main...HEAD` (Renovate's lockfile commit included) read-only, for both the correctness of the fix and behaviour changes in the upgrade that a passing build and test run would not catch, reporting Critical / Important / Minor findings. This is in addition to Phase 4's self-review.
   3. Fix every Critical and Important finding and resolve each Minor as Fix, Drop or Question, as in Self-review above, but do not dispatch the review again. Commit, `pnpm verify`, and push any fixes, treating a failed push as in step 3. Post any new Questions as in step 4.
   4. Wait for CI with `gh pr checks <PR> --watch` (or, while a `renovate/stability-days` status is pending, as Phase 2 step 2's **Waiting for CI around it** describes). Either way, stop waiting after 90 minutes and report CI as unfinished in step 8. Then, also after giving up, run `/handle-pr-reviews <PR> --skip-deploy-local` once, which handles failing checks and any comments from people. Do not restart Phase 4 afterwards. That run can re-acquire the review lock after a developer question and leave it for this session to release, so once it returns, run `release-review-lock <headRefName>` again (`{"released": false}` is the normal result; on a non-zero exit or unparseable output, retry it once, then warn and continue).

   Then record the outcome **Opus review** and go to step 6.

   **After the loop** — however it ended (clean, handled without code changes, an ambiguous item, no fix commits, the iteration cap, or timed out and skipped) — release the review lock before continuing, so the next queued session can start immediately rather than waiting out the staleness threshold:
   ```bash
   node tools/dev-workflow-cli/dist/main.js release-review-lock <headRefName>
   ```
   It prints `{"released": true}` normally, or `{"released": false}` if a **Skip the review loop** choice in (b)/(b3) left it released, or if a nested `handle-pr-reviews` dispatch already released it for its own ambiguous-item stop — all of these are fine, and none is an error. A non-zero exit is a one-line warning, never a stop.

   Then print a brief status line naming how the loop ended, and continue. Step 6's `deploy-local` offer and step 7's mergeability re-check both run unlocked, exactly as in `implement`: neither triggers a review, and `deploy-local` can wait indefinitely on a developer.

6. **Offer a local look.** **REQUIRED SUB-SKILL:** Use the `deploy-local` skill, exactly as `implement`'s Phase 6 step 6 does — this is the only `deploy-local` offer this skill produces, since step 5c suppresses `handle-pr-reviews`' own. It is worth making even for a dependency bump: an updated runtime library can break at startup in ways no unit test covers. Do not ask the developer separately before invoking it — `deploy-local` asks which of its actions to run.

7. **Re-check mergeability before the final report.** The review loop above can run long (up to 10 iterations, each waiting up to 20 minutes), and `main` may have advanced or the branch may have gone stale in that time — the mergeability check in Phase 2 step 6 only covers the "No code changes needed" exit, not this pushed-fix path. Re-run it now:
   ```bash
   gh pr view <PR> --json mergeable,mergeStateStatus,isDraft
   ```
   Same blocking conditions as Phase 2 step 6: if `isDraft` is `true`, or `mergeable` is `CONFLICTING`, or `mergeStateStatus` is `DIRTY`/`BEHIND`/`BLOCKED`/`UNSTABLE`, report PR #<PR> as blocked on a stale, conflicting, or otherwise non-ready branch (naming the reported status, or that it's a draft) instead of ready — the developer will need to resolve it (this skill still does not merge `main` in on its own). Phase 2 step 6's rules for a release-age status apply here too. They follow Phase 2's verdict, not the live status, which the push removes: unless the minimum age has passed by now or the pushed fix switched to a dated release that is already old enough (an **Overdue or unclear** verdict stays reported as stuck), report the PR as held, even if GitHub calls it `CLEAN`. Otherwise (`mergeable: MERGEABLE` with a clean `mergeStateStatus`, or `UNKNOWN` treated as non-blocking) continue to report ready as below.

8. **Skill ends.** Human review and merge happen outside this workflow, same as `implement`. Renovate's PR is now updated in place and has been through Claude's self-review. Report the review loop's recorded outcome from step 5 alongside the mergeability result: only say the change "has also been through an independent bot pass" when step 5's outcome was **Clean** or **Handled without code changes** — for **Opus review** (add that CodeRabbit skipped the PR and an Opus subagent reviewed it instead), **Skipped**, **Timed out and skipped**, **Iteration cap reached**, or **Ambiguous item surfaced**, say plainly that the bot review did not complete (naming which of those it was) rather than implying one did. Then report the PR as ready for the developer to merge, blocked, or held by the release-age check, per the mergeability check above. If Phase 2 found a pending release-age status, always report its verdict and any answer the developer gave, even though the status no longer shows. If the minimum age has not passed, say when it does and recommend not merging before then. Once it has merged, use the `wrap-up` skill to verify the merge and clean up the worktree and branch.

---

## Out of scope

- **Batch-processing or triaging several stuck Renovate PRs in one run.** One PR per invocation, chosen by the developer. Run the skill again for the next one.
- **Any change to `renovate.json5`.** Its automerge rules, grouping, labelling, and disabled packages are deliberate decisions the developer makes directly — a skill run reacting to one awkward PR is the worst possible vantage point from which to retune them.
- **Node version and `@types/node` updates.** `renovate.json5` disables Renovate for both; they belong to `code-hygiene`'s Node version task, which moves them in lock-step with every Dockerfile `FROM node:...` line.

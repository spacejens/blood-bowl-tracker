---
name: code-hygiene
description: Use for an on-demand code hygiene pass in the blood-bowl-tracker project — updates the pinned Node version (.nvmrc, Dockerfile base images, and @types/node in lock-step), removes unused dependencies and dead code, fixes dependencies that should be devDependencies, runs a security audit, fixes workspace version mismatches, removes obsolete or risky pnpm overrides and release-age exclusions, checks for circular dependencies, refreshes the TP scraper's browser identification, corrects GitHub Actions version labels, and fixes lint/formatting, opening a single PR with the results. Ordinary dependency and Docker image updates are handled by Renovate, not this skill.
---

# code-hygiene

Runs a fixed set of code hygiene checks — Node version updates, unused dependency/dead code removal, dependency placement (dependencies vs. devDependencies), a security audit, workspace version consistency, stale or risky `pnpm-workspace.yaml` overrides and release-age exclusions, circular dependency detection, TP scraper browser identification, GitHub Actions version labels, lint, and format — and opens a single pull request with the results. Unlike `implement`, there is no specification or planning step: the checks and their order are fixed every run.

Ordinary npm dependency updates and Docker image tag bumps are **not** part of this skill — Renovate proposes those as its own PRs, configured by `renovate.json5` at the repo root. The one exception is the Node version, which this skill still owns (Task 1) because it has to move `.nvmrc`, every Dockerfile `FROM node:...` line, and every workspace's `@types/node` in lock-step; `renovate.json5` disables Renovate for `node` and `@types/node` so the two systems never conflict.

## Invocation

```
/code-hygiene
```

Takes no arguments; always runs the full fixed task list below.

## Relationship to implement

This skill reuses `implement`'s Setup, Development, Self-review, and Integration phases directly — read `.claude/skills/implement/SKILL.md` and follow those phases exactly, with the differences below. There is no Specification or Planning phase: the fixed task list in this document stands in for the "approved plan" that the Development phase executes.

### Setup — differences from implement's ad-hoc mode

Follow implement's ad-hoc-mode Setup phase, with these changes:

- Skip its text-description step (there is no free-form feature description) and its branch-name derivation step (there is no description to derive a slug from — see branch name below). Go straight to worktree creation.
- **REQUIRED SUB-SKILL:** Use `superpowers:using-git-worktrees` to create an isolated worktree, exactly as implement's Setup phase does.
- Branch slug is always `code-hygiene-{YYYY-MM-DD}` using today's date — no confirmation prompt. As in `implement`, `EnterWorktree` applies its `worktree-` prefix, so the branch created is `worktree-code-hygiene-{YYYY-MM-DD}` (e.g. `worktree-code-hygiene-2026-07-03`) and that is its permanent name — do not rename it.
- Print a brief status line confirming the worktree path and baseline test result, then continue immediately into the fixed task list below (standing in for implement's Development phase).

### Development, Self-review, Integration — same as implement, with these differences

- **Development:** execute the fixed task list below instead of a written plan. Otherwise identical — one commit per completed task, `pnpm verify` after each, `superpowers:test-driven-development` and `superpowers:systematic-debugging` apply exactly as implement's Development phase describes when a task involves writing or fixing code.
- **Self-review:** identical to implement's Self-review phase.
- **Integration:** identical to implement's Integration phase, except the PR:
  ```bash
  gh pr create \
    --title "Code hygiene: <YYYY-MM-DD>" \
    --assignee @me \
    --body "$(cat <<'EOF'
  ## Summary
  <one bullet per task that made a commit, summarizing what changed>
  EOF
  )"
  ```
  No `Closes #N` — a `code-hygiene` run isn't tied to a GitHub issue.

## Config files

Two of the three tools below read a config file, committed at the repo root: `knip.jsonc` and `syncpack.config.js`. These are living files: a developer may hand-edit them later (e.g. to mark a dependency as intentionally unused via Knip's `ignoreDependencies`, group specific dependencies together via syncpack's `versionGroups`, or silence a false-positive dead-code finding), and those edits must persist across future `code-hygiene` runs — this skill never overwrites them.

### `knip.jsonc`

Read the committed `knip.jsonc` itself for the current configuration; it is the source of truth and carries comments explaining each option. It reports unused exports from package entry files too (`includeEntryExports`), so an export that no other workspace imports is a finding even when it sits in a package's `src/index.ts`. Silence a false positive with `ignore` for whole files or `ignoreIssues` with the relevant issue type, such as `exports`; use `ignoreDependencies` only for dependency findings. Add a comment saying why.

### `syncpack.config.js`

```js
// Full config reference: https://syncpack.dev/config-file
/** @type {import('syncpack').RcFile} */
module.exports = {
  // Add versionGroups or semverGroups here to let specific dependencies
  // intentionally diverge across workspaces instead of being flagged, e.g.:
  // versionGroups: [
  //   { label: 'pin typescript everywhere', dependencies: ['typescript'], pinVersion: '5.9.3' },
  // ],
};
```

madge (circular dependencies) takes no config file — it's invoked with CLI flags only.

All three tools are already pinned root `devDependencies` with their `hygiene:*` scripts already in root `package.json` — nothing to install or bootstrap; every task below that uses one of these tools just runs its script. Task 1 (Node version updates) is the exception: it queries nodejs.org, Docker Hub, and `npm view` directly rather than running a `hygiene:*` script.

`renovate.json5` at the repo root is a third config file this skill never touches at all — it belongs to Renovate, which runs on its own outside any `code-hygiene` pass. It is mentioned here only so a reader looking for "where did dependency updates go" finds the answer.

## Fixed task list (Development phase)

One commit per task, `pnpm verify` after each (per implement's Development phase discipline). A task that finds nothing to change makes no commit.

### Task 1: Node version updates

Node's base-image tag is tied to the Node version this repo runs, so it can't be bumped on its own: it moves together with `.nvmrc` and every workspace's `@types/node`, all three in lock-step. That lock-step requirement — plus LTS-aware resolution of the `-alpine` tag suffix this repo uses — is why this one update stays here instead of going to Renovate (see https://github.com/renovatebot/renovate/issues/13270). Every *other* npm dependency and every other pinned Docker image tag (currently `postgres` and `schemaspy` in `docker-compose.yml`) is Renovate's job, and `renovate.json5` sets `enabled: false` for `node` and `@types/node` so the two systems never propose competing updates.

Scope: `.nvmrc`, every `FROM node:...` line in every `Dockerfile*` (currently the two build stages of `apps/discord-bot/Dockerfile`), and every workspace `package.json` that declares `@types/node`. These all change together, in a single commit.

This task computes its four targets fresh from external sources every run — never diffed against "what changed since last time" — so a run started with `.nvmrc`, the Dockerfile tag, and `@types/node` already out of step with each other (e.g. from a manual edit) self-heals to the same computed target. No separate drift-detection mode is needed.

1. **Determine the target Node major.** Query `https://nodejs.org/dist/index.json`, filter to entries where `lts` is truthy, take the newest entry — its major version is the target. LTS-only, per project policy: this repo runs a production service and should stay on a supported line, never a Current release. (Node's release schedule used to skip LTS for odd-numbered majors entirely, but starting with Node 27 every major eventually reaches LTS, so oddness alone is no longer a valid signal — the `lts` filter above is what actually enforces the policy, and is unaffected by that change.)
2. **Determine the target `.nvmrc` version.** The highest full version (`<major>.<minor>.<patch>`) nodejs.org's index reports for the target major.
3. **Determine the target Dockerfile tag.** The Dockerfile pins the exact Node version and the Alpine release, `<target-full-version>-alpine<alpine-version>` (e.g. `26.15.1-alpine3.24`), so a rebuild never silently picks up a different Node patch or Alpine release. Query Docker Hub's tag listing for `library/node`, filter to tags matching `^<target-full-version>-alpine[0-9]+\.[0-9]+$` (the bare `-alpine` alias and the other variants don't match), and take the one with the highest Alpine version:
   ```bash
   curl -s "https://hub.docker.com/v2/repositories/library/node/tags/?page_size=100&name=<target-full-version>-alpine" | jq -r '.results[].name'
   ```
   This guards against a Node release that nodejs.org lists but Docker Hub has not published an alpine image for yet. If no tag matches, stop and ask the developer whether to wait for the image or skip the Node update.
4. **Determine the target `@types/node` version per workspace.** `npm view @types/node versions --json`, filter to versions whose major equals the target Node major, take the highest. Apply per workspace `package.json` that declares `@types/node` (root and/or individual workspaces, whichever currently list it).

Find the files that must change with:

```bash
find . -not -path "./node_modules/*" -not -path "*/node_modules/*" -name "Dockerfile*" -exec grep -Hn "^FROM node:" {} \;
grep -rn '"@types/node"' --include=package.json --exclude-dir=node_modules .
```

Skip stage-alias `FROM` lines (a `FROM builder` referring to an earlier `AS builder` stage in the same file carries no tag to update).

If `.nvmrc`, every `FROM node:...` line, and every workspace's `@types/node` entry already match the computed targets, this task makes no commit. Otherwise:

1. Edit `.nvmrc` to the target full version.
2. Edit every `FROM node:...` line in the repo to `FROM node:<target-dockerfile-tag>`, the full tag from step 3 above (e.g. `FROM node:26.15.1-alpine3.24`).
3. Edit every workspace `package.json`'s `@types/node` entry to the target version, preserving its existing range-prefix style (`^`, `~`, or exact).
4. Re-source nvm so the rest of this task's verification runs under the new Node, not the previous shell's stale interpreter:
   ```bash
   source ~/.nvm/nvm.sh && nvm install && nvm use
   ```
   (`nvm install` with no version argument reads `.nvmrc` in the current directory.)
5. `pnpm install` (refreshes the lockfile for the `@types/node` bump, and reinstalls under the new Node for any native deps).
6. `pnpm verify`.
7. **Build the Docker image**, but only once step 6 passes — `pnpm verify` only confirms nothing else in the repo broke under the new Node; it does not confirm the new base image actually builds, because `verify` reinstalls and rebuilds under the *host's* Node/OS, not inside the Docker build context, and an alpine base bump can break native-module builds in ways `pnpm verify` alone won't catch:
   ```bash
   docker compose build discord-bot
   ```
8. **If both pass:** one commit covering `.nvmrc`, every changed `Dockerfile*`, every changed `package.json`, and `pnpm-lock.yaml` together — e.g. "Update Node to 28 (LTS), sync .nvmrc and @types/node". This is one logical change; splitting it across commits would leave intermediate commits with a broken invariant (Dockerfile and `.nvmrc` disagreeing, `@types/node`'s major mismatched, or the lockfile out of sync with the manifests it was generated from — which would break CI's `--frozen-lockfile` install). Committing only after both checks pass avoids ever committing a Node bump whose Docker image doesn't build.
9. **If either fails:** **REQUIRED SUB-SKILL:** Use `superpowers:systematic-debugging` to diagnose, then:
   - **Mechanical migration** needed (e.g. a config flag renamed between major versions, or a native-module rebuild flag the alpine bump now requires) — make the fix now, as part of this same commit.
   - **Judgment call** needed (the fix isn't mechanical — it requires a product or architecture decision) — stop. Report what's already committed this run, then ask the developer whether to fix it manually and resume, skip the Node update and continue with the rest of the task list, or abort the run. Commits already made are not rolled back.

### Task 2: Security audit

```bash
pnpm run hygiene:audit:fix
pnpm run hygiene:audit
```

The first command attempts to update vulnerable packages to non-vulnerable versions within the lockfile (`--fix=update`, not `--fix=override` — `update` doesn't leave permanent `pnpm.overrides` entries in `package.json` behind once the real fix ships upstream). The second re-reports what's left. Run `pnpm verify`. If any vulnerability remains reported, stop and ask the developer how to proceed (accept the risk, find an alternative package, or abort the run) — do not leave it unmentioned or deferred to the PR description.

### Task 3: Unused dependencies / dead code / dependency placement

```bash
pnpm run hygiene:deadcode:fix
pnpm run hygiene:deadcode
pnpm run hygiene:deadcode:production
```

The first command removes what Knip can safely auto-fix. The second re-reports what's left (Knip can't auto-fix every issue type — e.g. some unused exports need a human judgment call about whether they're a public API); call this **Report A**. The third runs Knip in production mode, which scans only production source files and excludes `devDependencies` from consideration; call this **Report B** — any `dependencies` entry it reports as unused is unused specifically in production code (it may still be used in tests, scripts, or tooling).

**Compute placement candidates:** any package in Report B's "Unused dependencies" that does *not* also appear in Report A's "Unused dependencies". (Anything in both reports is fully unused everywhere — that's Report A's problem, handled by the stop condition below, not this step.) Report B's own output includes the exact `package.json` path for each finding.

For each placement candidate, investigate directly rather than moving it automatically:
- Grep that workspace's production `src` (excluding `test/`, config files, build scripts) for any import/require of the package.
- Check whether the package name appears in any `package.json` `scripts` entry in that workspace (CLI/bin usage is a legitimate non-import use).
- Consider known framework peer-dependency patterns (e.g. a NestJS package that requires `@nestjs/core` as an implicit peer of `@nestjs/common` even without a direct import) — this check overrides the first two: a package that is plausibly a framework core/peer dependency should not be called dev-only just because grep and scripts turned up nothing.

Then:
- **Confidently dev-only** — no import, no scripts usage, and no plausible framework core/peer role; move the entry from `dependencies` to `devDependencies` in that workspace's `package.json`, keeping its existing version specifier exactly as written.
- **Confidently a false positive** — leave it in place; no developer interruption needed.
- **Ambiguous** — stop and ask the developer (see Stop conditions below).

If any entries were moved, run `pnpm install` to refresh `pnpm-lock.yaml`. Run `pnpm verify` — but note that a pass here is not evidence the move was correct: a default `pnpm install` installs `devDependencies` for every workspace regardless of any production install boundary, so `pnpm verify` will pass even for a wrongly-demoted runtime dependency. The per-candidate investigation above is the only real safeguard against that, so err toward Ambiguous/stop whenever in doubt. If Report A (not Report B) reports any remaining issue, stop and ask the developer how to proceed (delete manually, mark as intentionally kept via `ignore`/`ignoreDependencies` in `knip.jsonc`, or abort the run) — this is a judgment call the skill should not make silently.

### Task 4: Workspace version consistency

```bash
pnpm run hygiene:versions:fix
pnpm run hygiene:versions
```

The first command fixes what syncpack can resolve automatically. The second re-reports what's left (syncpack can't always tell which of several divergent versions across workspaces is "correct"). Run `pnpm verify`. If the second command reports any remaining mismatch, stop and ask the developer which version should win, or how to configure a `versionGroups` entry in `syncpack.config.js` to allow the divergence intentionally.

### Task 5: pnpm-workspace.yaml overrides and release-age exclusions

`overrides` and `minimumReleaseAgeExclude` in `pnpm-workspace.yaml` are workarounds that outlive their reason, and no other task looks at them. An override keeps forcing a version onto a dependency after the advisory it was added for is gone, and a bump of its range (Renovate proposes those) can move the dependency to a different major than the one its dependent declares and was built and tested against. That combination can pass `pnpm verify`, because unit tests that mock the dependency never exercise it, and still fail against the real service. An exclusion exempts specific versions from `minimumReleaseAge` and does nothing once the lockfile has moved past them. Run this after Tasks 2–4, so the lockfile has settled. If `pnpm-workspace.yaml` has neither key, or both are empty, this task makes no commit.

**Overrides.** For each entry (`<selector>: <range>`, where the package being forced is the last name in the selector):

1. Record who depends on it and what they declare: `pnpm why <package> -r` lists the dependents, and each dependent's own range is in its `package.json` under `node_modules/.pnpm/<dependent>@<version>/node_modules/<dependent>/`.
2. Test whether it is still needed: save the current `pnpm audit` and `pnpm audit --prod` output, delete the entry, run `pnpm install`, then run both audits and `pnpm why <package> -r` again. Compare the advisories together with the dependency paths the audit prints, not the advisories alone: an advisory that already exists on a development dependency can reach a production dependency once the override is gone, without being a new advisory.
   - If neither audit prints an advisory and path pair that is absent from the output saved before removal, and every dependent the selector covered now resolves a version inside its own declared range, the override is **obsolete**: leave it removed.
   - Otherwise it is **still needed**: restore the entry, then run `pnpm install` so the lockfile and `node_modules` match it again.
3. For an override that is still needed, check whether it is **problematic**: its range allows a version outside what the dependent declares (above all a different major), it is broader than the patched version requires, or its selector no longer matches any installed package. Do not decide this silently: stop and ask the developer whether to narrow it to the patched in-range version, resolve the advisory another way, or accept it as is.

**Release-age exclusions.** For each `minimumReleaseAgeExclude` entry (`<package>@<version> || <version>`), delete the entry and run `pnpm install --frozen-lockfile`. pnpm checks the lockfile against `minimumReleaseAge` and prints "Lockfile passes supply-chain policies" when no exclusion is needed; if it fails naming a `<package>@<version>`, restore only that version. Looking the version up in the lockfile (`grep "^  <package>@<version>:" pnpm-lock.yaml`; scoped package names are quoted there) is a quick hint that an entry is obsolete, but the pnpm check is the verdict. If no entries remain, remove the `minimumReleaseAgeExclude` key and keep `minimumReleaseAge`.

Run `pnpm verify`, then make one commit covering everything removed, e.g. "Remove obsolete pnpm overrides and release-age exclusions".

### Task 6: Circular dependencies

```bash
pnpm run hygiene:cycles
```

Report-only — madge cannot fix a cycle automatically. If it reports any circular dependency, stop and ask the developer how to proceed. Unlike Tasks 2–5, this task never has a "fix" step — any finding here always pauses the run.

### Task 7: TP browser identification

The TP scraper presents itself to the TP site as a desktop Chrome, and the version in that user-agent ages. This task moves it to a current stable Chrome major so the identity stays plausible. The code is the only source of truth for the string: docs never repeat the version and must keep pointing at the code file.

1. Find every user-agent definition in TP-facing code (a new one may have appeared since the last run, for example in `tools/download-tp`):
   ```bash
   grep -rniE "user-agent|useragent" packages tools apps --include=*.ts --exclude-dir=node_modules --exclude-dir=dist --exclude=*.spec.ts
   ```
   Currently this is `BROWSER_HEADERS` in `packages/scrape-tp/src/tp-fetcher.service.ts`. Also note any doc under `docs/` that names a Chrome version for it. This step only reads; nothing is edited until the lookup in step 2 has succeeded, so a failed lookup leaves nothing uncommitted.
2. Determine the target: the current stable desktop Chrome major.
   ```bash
   curl -sf "https://versionhistory.googleapis.com/v1/chrome/platforms/mac/channels/stable/versions?pageSize=1" | jq -er '.versions[0].version'
   ```
   `curl -f` fails on an HTTP error status and `jq -e` fails on a missing version, so an error response or an empty list cannot slip through as `null`. Take the version's major `<N>`, which must be a plain number. If the lookup fails or `<N>` is not a number, stop and ask the developer.
3. Set every definition to `Chrome/<N>.0.0.0`, leaving the rest of the string (the macOS platform part and `Safari/537.36`) unchanged, and keeping all definitions on the same major. Replace any Chrome version a doc names with a pointer to the code file.
4. If every definition already uses `<N>` and no doc named a Chrome version in step 1, this task makes no commit. Otherwise (a code change, a doc correction, or both) run `pnpm verify` and make one commit, e.g. "Update TP scraper user-agent to Chrome <N>". `pnpm verify` cannot check the new string against the live TP site; if TP later answers with a 403, treat it as any other TP block.

### Task 8: GitHub Actions version labels

Every action in `.github/workflows/` is pinned as `@<sha> # <label>`, and Renovate reads the label to decide what to track. A label naming a moving tag, such as `# v7`, makes Renovate propose digest-only updates when the tag moves. Those carry no release date, so `renovate/stability-days` stays pending and the PR sits open. A label naming the release, such as `# v7.2.0`, gets dated version updates instead. Workflow lint rejects a missing or bare-major label, but works offline; this task catches a label that does not match its SHA, or a two-part moving tag.

1. List the pins:
   ```bash
   grep -rhoE "uses: [^ ]+@[0-9a-f]{40}.*" .github/workflows | sort | uniq -c
   ```
2. For each distinct action and SHA, list the tags pointing at that SHA. The repository is the first two path segments of the action name (`superfly/flyctl-actions/setup-flyctl` lives in `superfly/flyctl-actions`):
   ```bash
   git ls-remote --tags https://github.com/<owner>/<repo> | grep <sha>
   ```
   For an annotated tag, the line ending in `^{}` carries the commit SHA; the tag name is what precedes that suffix.
3. The label must be the matching tag with the most dot-separated parts: `v7.2.0` rather than `v7`, and `1.6` rather than `1` for an action that publishes no third part (between equals such as `1.6` and `v1.6`, keep the form the label uses). Where a label differs or is missing, change the comment in every place that pin appears, leaving the SHA unchanged.
4. If no tag points at the SHA, or the only matching tags are a bare major such as `v7` or `1`, stop and ask the developer.

If any label changed, run `pnpm verify` and make one commit.

### Task 9: Lint

```bash
pnpm lint:fix
```

Run `pnpm verify`. Per this project's existing convention (`CLAUDE.md`), hand-edit only failures `pnpm lint:fix` can't auto-resolve — this is routine mechanical work, not a judgment call, so it is not a stop condition.

### Task 10: Format

```bash
pnpm format:fix
```

Run `pnpm verify`.

## Stop conditions

Any finding a task can't safely auto-fix pauses the run immediately for developer direction, rather than being deferred into the PR description:

- Task 1: a Node update's `pnpm verify` failure or Docker image build failure that needs a judgment call to resolve (not just mechanical migration) after `systematic-debugging`. See Task 1 above for the full workflow. Commits already made earlier in the run are kept, not rolled back.
- Task 2: a security vulnerability with no available patched version.
- Task 3: any dead-code/unused-dependency finding Knip couldn't auto-fix, or any dependency-placement candidate whose dev-only-vs-production-need status can't be confidently determined after investigation.
- Task 4: any version mismatch syncpack couldn't auto-fix.
- Task 5: an override that is still needed but problematic (see Task 5), or a removal whose audit result can't be interpreted with confidence.
- Task 6: any circular dependency at all (this check never auto-fixes).
- Task 7: the stable Chrome version lookup failing.
- Task 8: an action pin whose SHA has no tag, or only a bare major tag.

Tasks 9 and 10 have no stop condition — remaining lint/format issues after `--fix` are routine hand-edits per this project's existing convention, not judgment calls.

When paused, report what was found, what's already committed so far in the run, and wait for developer direction (fix manually, skip this item and continue, or abort the run) before resuming.

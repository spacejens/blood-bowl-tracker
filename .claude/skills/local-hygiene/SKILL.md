---
name: local-hygiene
description: Use for an on-demand cleanup of the developer's local environment around the blood-bowl-tracker repository — stale specs and plans in docs/plans, obsolete or shareable auto-memories, merged or abandoned worktrees and branches, leftover Docker containers, volumes and images, gitignored config drift, unused nvm Node versions and the pnpm store, stale paths and scripts in skills and CLAUDE.md, and stray scratch files. Asks before every destructive step, and opens a PR only when the run committed something.
---

# local-hygiene

`code-hygiene` keeps the repository tidy. This skill keeps the developer's local environment around it tidy, so stale state does not mislead future Claude sessions or waste disk space. It walks a fixed list of areas in a fixed order. Most of what it cleans is local and uncommitted. The two areas that can change committed files (Area 2, migrating a memory into project files, and Area 7, fixing stale skill references) commit in this run's own worktree and reach `main` through a normal PR.

## Invocation

```
/local-hygiene
```

Takes no arguments; always walks every area below, in order.

## Confirmation rule

These rules apply to every area:

- Show the findings in full first, as text in the message: paths, names, and sizes where they are cheap to get. Then ask through `AskUserQuestion`.
- Ask before anything destructive on the local machine. Local state is not in git, so a wrong deletion cannot be recovered.
- "Leave it" is always one of the options. Nothing is deleted unprompted. An area with no findings is reported in one line and passed without a question.
- Delete exactly the confirmed items, by exact path or name. Never use a broad command (`docker system prune`, `git clean`, `rm -r` on a parent directory) in place of the confirmed list.
- For more items than one question holds, split them per the option-ceiling rule in `CLAUDE.md`'s "Developer prompts" section.
- If the harness refuses a command because it reaches outside this worktree (worktree isolation), do not look for a way around it: print the exact command and ask the developer to run it themselves, for example by typing `! <command>` in their prompt.

## Relationship to implement

Like `code-hygiene`, this skill reuses `implement`'s phases instead of repeating them: read `.claude/skills/implement/SKILL.md` and follow the phases named here, with the differences below. There is no Specification or Planning phase: the fixed area list stands in for the approved plan.

### Setup — differences from implement's ad-hoc mode

- Skip the text-description and branch-name derivation steps. The kind label is always `development`.
- **REQUIRED SUB-SKILL:** Use `superpowers:using-git-worktrees` to create the worktree, exactly as implement's Setup does. The branch slug is always `local-hygiene-{YYYY-MM-DD}` with today's date, with no confirmation prompt, so `EnterWorktree` creates the branch `worktree-local-hygiene-{YYYY-MM-DD}`. Do not rename it. If that branch or worktree already exists (an earlier run the same day), add a numeric suffix, for example `local-hygiene-{YYYY-MM-DD}-2`.
- Run implement's install, build and `sync-gitignored` steps unchanged. The build is what makes the `tools/dev-workflow-cli` subcommands below available.
- Print a status line with the worktree path and branch, then start Area 1.

### Self-review and Integration — only if something was committed

Only Areas 2 and 7 commit. When every area is done:

- **At least one commit:** run implement's Self-review and Integration phases unchanged, except for the PR itself. This includes the review lock and Phase 6 step 5, the automated review loop. The loop is not optional and is never skipped or deferred, whatever the size of the change (even a few lines of docs): opening the PR triggers CodeRabbit anyway, so its review has to be waited for and handled. This skill does not use implement's skip paths: at the wait-timeout and comment-update-failure pauses, offer only the options that keep the loop going (keep waiting, retry), never **Skip the review loop**. With a single option left, `AskUserQuestion` cannot be used (it needs at least two), so ask a plain conversational question instead, keeping implement's lock release before and re-acquire after it; and if `gh api user --jq .login` fails, retry it, and if it still fails ask the developer for their login and use that, never skip the loop. Do not end the run, or offer to remove the worktree, before the loop has finished:
  ```bash
  gh pr create \
    --title "Local hygiene: <YYYY-MM-DD>" \
    --assignee @me \
    --label development \
    --body "$(cat <<'EOF'
  ## Summary
  <one bullet per area that made a commit, summarizing what changed>
  EOF
  )"
  ```
  No `Closes #N`: a run is not tied to an issue.
- **No commits:** there is nothing to review or merge, so open no PR. Go straight to [Ending the run](#ending-the-run).

Local-only cleanup happens in every run, whether or not anything is committed.

## Areas

### Area 1: Ephemeral docs

```bash
node tools/dev-workflow-cli/dist/main.js list-stale-plans
```

It scans the main checkout's `docs/plans` and `docs/superpowers`, ties each file to an issue or PR by `issue-<N>-` or `pr-<N>-` in its file name, and prints `obsolete` (issue closed, PR merged or closed), `open` and `untied` files, each `path` absolute. See [dev-workflow-cli's `list-stale-plans` usage](../../../docs/dev-workflow-cli/index.md#list-stale-plans-usage).

1. Keep the `open` files without asking; mention how many there are.
2. List every `obsolete` file with its number, kind and state, then ask: delete them all, choose which to delete, or leave them.
3. List the `untied` files with their reasons, then ask: decide them one by one, delete them as a group, or leave them. A file untied because its lookup failed is never treated as obsolete; it comes up again next run.
4. Delete the confirmed files with plain `rm` of the exact paths printed. They already point into the main checkout, the target of a worktree's `docs/plans` symlink.

### Area 2: Memories

The project's auto-memory directory is the one holding the `MEMORY.md` index named in the session context. Read `MEMORY.md` and every memory file it lists. This is the only area that reads outside the repository, and it reads only that directory.

Classify each memory, and show the reasoning for each:

- **Obsolete**: it describes something that no longer holds, such as the blocker of a closed issue, a bug since fixed, or a workaround for tooling that has changed. Check against the repository or GitHub before calling a memory obsolete; never judge by age alone.
- **Migrate**: knowledge that would help any developer on this project and belongs in a committed file: a convention for `CLAUDE.md`, a step for a skill, a fact for a page under `docs/`.
- **Keep**: anything about the developer personally or their preferences, which always stays, and anything still useful that does not fit a committed file.

Then:

1. Show the obsolete memories with their reasoning and ask which to delete. For each confirmed one, `rm` the memory file and remove its line from `MEMORY.md`.
2. Show each migrate candidate with its target file and the exact text to add, and ask per memory: migrate it, keep it as a memory, or leave it. Write the confirmed text into the target files in this worktree, making skill-file edits in this session, never in a subagent. Commit all migrations together, in one commit.
3. Only after that commit exists, remove each migrated memory file and its `MEMORY.md` line. If the commit failed, leave the memories untouched.

### Area 3: Worktrees and branches

```bash
node tools/dev-workflow-cli/dist/main.js list-stale-worktrees
```

It fetches `origin`, ties every other worktree and local branch to its PR, and prints `removable`, `needsDecision` and `kept` entries, each with `branch`, `worktreePath`, `missingDirectory`, `locked`, `pullRequest`, `dirty`, `commitsNotOnMain`, `unpushedCommits` and a `reason`. A locked worktree belongs to a live Claude Code session and is always reported as `kept`. It never lists the current worktree, the main checkout or their branches. See [dev-workflow-cli's `list-stale-worktrees` usage](../../../docs/dev-workflow-cli/index.md#list-stale-worktrees-usage).

1. Mention the `kept` entries and leave them. Never unlock a worktree, and never retry a failed removal with `git worktree remove -f -f` or `git worktree unlock`: if any removal command in this area fails, report the error and leave that entry.
2. List the `removable` entries (worktree path, branch, PR and its state), then ask: remove them all, choose which, or leave them. An entry with no PR may be a worktree another session has just created and not yet committed to, so list those separately and ask about them per entry, saying so. A `removable` worktree can still hold gitignored files (local config, data), which the clean check does not see. For each confirmed entry:
   - If it has a `worktreePath`: `git worktree remove <worktree-path>`.
   - Then the branch, checked against `origin/main` exactly as `wrap-up`'s branch-deletion step does: `git merge-base --is-ancestor <branch> origin/main`, and only on exit 0, `git branch -D <branch>`. If the check fails, report it and leave the branch.
3. For each `needsDecision` entry, show its reason and the facts behind it, and ask **per entry**: leave it, or remove it anyway. Say plainly what removing loses (uncommitted changes, commits that exist nowhere else). Only on an explicit "remove anyway":
   - For a missing worktree directory: `git worktree prune`. It clears the record of every missing worktree directory, not only this one, so it can honor only one decision for the whole set: show the exact set of missing-directory entries first (`git worktree prune --dry-run --verbose`), and run it once, only when the developer approves removing every entry in that set. If they leave any of them, skip pruning. Just before running it, repeat the dry run and compare: if the set differs from the approved one (a worktree directory disappeared while waiting), skip pruning and show the new set instead. Git cannot prune selected records, so this narrows the window without closing it. The facts of such an entry are unknown, since there is no directory to inspect; say that instead of showing zeros.
   - Otherwise, when there is a worktree, `git worktree remove --force <worktree-path>`; then, when there is a branch, `git branch -D <branch>`.
4. Never check out, pull or fast-forward local `main`, and never touch the current worktree or the main checkout.

### Area 4: Docker

Scope is this project only: the fixed-name `postgres` and `discord-bot` containers, the `<project>_postgres_data` volumes and the `<project>-discord-bot` images that `deploy-local` creates. Compose's project name is the checkout directory's basename, lowercased, with characters other than letters, digits, `-` and `_` dropped.

1. List what exists:
   ```bash
   docker ps -a --filter "name=^postgres$" --filter "name=^discord-bot$" --format '{{.Names}}\t{{.Status}}\t{{.Label "com.docker.compose.project"}}'
   docker volume ls --filter "label=com.docker.compose.volume=postgres_data" --format '{{.Name}}\t{{.Label "com.docker.compose.project"}}'
   docker images --filter "reference=*-discord-bot" --format '{{.Repository}}\t{{.ID}}\t{{.Size}}'
   ```
2. Work out the live projects: the project name of every checkout in `git worktree list --porcelain`, the main checkout included, as it stands after Area 3.
3. A project that is not live counts as this repository's only when the branch `worktree-<project>` exists or existed: `git for-each-ref refs/heads/worktree-<project>` finds it locally, and `gh pr list --head worktree-<project> --state all` finds a PR for it (a project's name is its worktree directory's basename, and `EnterWorktree` names the branch `worktree-` plus that). The filters above match any Compose project on the machine, because `postgres_data` is a common volume name, so never offer a project this check cannot tie to this repository: list it separately as "unrecognized project, probably not this repository" and leave it alone. The candidates are:
   - every **exited** fixed-name container whose project is live or recognized. Removing one of a live project loses only the stopped container; its volume stays.
   - every volume whose project is recognized and not live. Say for each which database it holds: the local database of a checkout that no longer exists.
   - every image whose `<project>` prefix is recognized and not a live project.

   A running container is never a candidate, and nothing else of a live project is either. The main checkout's volume holds the long-lived local database and is therefore never offered.
4. Show the list and ask which to remove. Remove the confirmed items in this order, so nothing is still in use when its turn comes: `docker rm <container>`, then `docker volume rm <volume>`, then `docker rmi <image>`.

Never run `docker system prune`, `docker volume prune` or `docker image prune`.

### Area 5: Config drift

`check-drift` compares the gitignored config files of the worktree it runs in with the main checkout's. Run it from every linked worktree still present after Area 3, this run's own included:

```bash
cd <worktree-path> && node <this-worktree-path>/tools/dev-workflow-cli/dist/main.js check-drift
```

Worktree isolation will probably refuse running it in a worktree other than this one; in that case print the command and ask the developer to run it, per the confirmation rule. Report each worktree's `drifted` diffs and `worktreeOnly` paths, as `wrap-up` describes them. This area is report-only: resolving drift is the developer's decision, made in that worktree (for example through `wrap-up` when its work is finished). Ask nothing.

### Area 6: Node versions and the pnpm store

Run `nvm` in this session only, never in a dispatched subagent.

1. Read the pinned version from `.nvmrc`, and list the installed versions:
   ```bash
   source ~/.nvm/nvm.sh && nvm ls --no-colors
   ```
2. List every installed version that does not match `.nvmrc`, noting that other projects on this machine may still use them, and ask which to uninstall. For each confirmed version, run `source ~/.nvm/nvm.sh && nvm uninstall <version>`. Never offer the pinned version, the active one, the `default` alias's version, or a version that the `.nvmrc` of another worktree still present pins.
3. Show where the pnpm store is and how big it is:
   ```bash
   pnpm store path
   du -sh <store-path>
   ```
   Explain that `pnpm store prune` removes packages that no project on this machine references any more, so a later install elsewhere may download some of them again. Ask whether to run it; on yes, run `pnpm store prune`.

### Area 7: Stale skill and CLAUDE.md references

```bash
node tools/dev-workflow-cli/dist/main.js check-stale-references
```

It prints `findings`, each with `file`, `line`, `reference` and `kind`: a backticked repo path that does not exist (`path`), a pnpm script the root `package.json` does not define (`script`), or a `@blood-bowl-tracker/*` name no workspace has (`workspace`), in `CLAUDE.md` and every skill's `SKILL.md`. See [dev-workflow-cli's `check-stale-references` usage](../../../docs/dev-workflow-cli/index.md#check-stale-references-usage). It is a heuristic, and false positives are expected.

1. Verify every finding by hand: read the line, and look for where the referenced thing went (`git log --follow -- <path>`, a search for its new name). Drop false positives, saying why.
2. Fix the real ones in this worktree. This session makes the edits itself, never a dispatched subagent, as "Keeping skills current" in `docs/development-workflow.md` requires. A finding with exactly one reasonable correction is fixed without asking. One with more than one reasonable correction, or whose target is simply gone, is asked about through `AskUserQuestion`.
3. Commit all fixes together, in one commit, then rerun the command to confirm the fixed findings are gone.

### Area 8: Scratch files

List the untracked and ignored files in this worktree and in the main checkout:

```bash
node tools/dev-workflow-cli/dist/main.js list-scratch-files
```

It runs `git status` in both checkouts itself and leaves out these known locations:

- build output and dependencies: `node_modules/`, `dist/`, `build/`, `coverage`, `*.tsbuildinfo`
- IDE settings: every `.vscode/` directory, which is the developer's own and is kept
- `docs/plans`, `docs/superpowers/` (Area 1 covers them) and `.superpowers/`
- data directories: every `tools/<name>/data`
- the gitignored config files listed in `packages/dev-workflow-shared/src/gitignored-files.ts`, and every `.env*` file
- local Claude state: `.claude/worktrees/`, `.claude/review-lock/`, `.claude/settings.local.json`

It prints three groups, `scratch`, `regenerable` and `mainUntracked`, each entry with `checkout` (`worktree` or `main`), `path` (relative to that checkout), `kind` (`file` or `directory`) and `sizeBytes`. A `directory` entry never contains an excluded path: an ignored directory that does is listed only as its other files, one by one (a generated report such as `docs/schemaspy-output/` bundles a `dist` directory, so it comes out as hundreds of files; show those summarized per top-level directory with a total size, and pass every listed file under it when the developer confirms it). See [dev-workflow-cli's `list-scratch-files` usage](../../../docs/dev-workflow-cli/index.md#list-scratch-files-usage).

Look up the last modified time of every `scratch` and `mainUntracked` entry (`stat`; for a directory, the newest time among it and everything inside it, since editing a file leaves its directory's time unchanged), and give it for each item both in the findings and in the question that asks about deleting it: the developer cannot judge a scratch item without knowing how old it is.

Show all three groups with sizes: `regenerable` (generated reports: `tools/<review-tool>/output/`, `docs/schemaspy-output/`, mutation-testing `reports/mutation/` and `.stryker-tmp/`) marked as regenerable; `mainUntracked` (every untracked entry of the main checkout) saying it may be stray work from a session (`wrap-up` treats it that way) rather than scratch; and `scratch`, everything else. Ask which to delete. Show the final deletion set before asking for confirmation. Pass exactly the confirmed entries, each `{ "checkout", "path" }` copied from the listing, to:

```bash
node tools/dev-workflow-cli/dist/main.js delete-scratch-files <<'EOF'
[{ "checkout": "main", "path": "notes.md" }]
EOF
```

If the harness refuses the heredoc form, write the JSON to a plain file in the scratchpad and run `cat <file> | node tools/dev-workflow-cli/dist/main.js delete-scratch-files` instead. It deletes only entries a fresh scan still lists, and nothing else. See [dev-workflow-cli's `delete-scratch-files` usage](../../../docs/dev-workflow-cli/index.md#delete-scratch-files-usage). Report its `deleted` entries, each `refused` entry with its reason, and each `failed` entry with its error. Do not delete a refused or failed entry another way.

## Ending the run

End with a summary per area: what was found, what was removed, what was left and why, and what was committed. If a PR was opened, include its URL. If not, offer to remove this run's own worktree and branch: `ExitWorktree` with `action: "remove"`, which deletes the branch with it.

## Non-goals

- No change to the repository other than Areas 2 and 7's commits, and nothing pushed except this run's own branch.
- No scheduling or automatic runs: started by hand only.
- Does not replace `wrap-up`, which finishes one piece of work right after its PR merges; this skill sweeps up whatever was left across all of them.

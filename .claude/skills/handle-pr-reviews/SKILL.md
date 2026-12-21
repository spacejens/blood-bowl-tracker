---
name: handle-pr-reviews
description: Use when processing review feedback on an open pull request in the blood-bowl-tracker project — finds unhandled review comments (inline threads, top-level PR comments, and findings embedded in a submitted review's body) and failing CI checks, fixes or rejects each with verification, pushes the results, and replies to every comment (or posts a CI-failure summary) tagged as posted by Claude
---

# handle-pr-reviews

Finds unhandled review feedback on a pull request — inline review threads, top-level PR comments, and findings embedded in a submitted review's own body text — resolves each item with a verified fix commit or a documented rejection, pushes the results together, and replies to every item — clearly tagged so Claude's comments are never mistaken for the developer's own. This matters most during self-review through GitHub's UI, where both review comments and replies are posted through the same authenticated `gh` account.

## Invocation

```
/handle-pr-reviews
/handle-pr-reviews <N>
/handle-pr-reviews <N> --skip-deploy-local
```

With no argument, the target PR is resolved from the current git branch. With a PR number `<N>`, that PR is used instead.

`--skip-deploy-local` skips Phase 6 entirely: no `deploy-local` hand-off is offered, whatever this run did. It exists for `implement`'s Phase 6 automated review loop, which dispatches this skill unattended after each push — an interactive `deploy-local` offer there would stall the loop waiting on a developer decision nobody is present to make. Nothing is lost by skipping it: `implement` makes its own `deploy-local` offer once its loop ends. Report the skip and its reason in Phase 7 rather than silently doing nothing, so the summary and the developer both have a clear record of what happened and why. The two invocation forms above never carry this flag, so a developer running this skill standalone is unaffected.

## Comment tag convention

Every comment or reply this skill posts starts with a fixed tag line, verbatim, as its first line. This is how Phase 1 tells Claude's own past comments apart from everyone else's — comment author `login` cannot be used for this, since Claude posts through the developer's own authenticated `gh` account.

Inline thread replies:
```
**Comment by Claude**

<body>
```

Top-level PR comments:
```
**Comment by Claude** (re: <permalink to the comment being addressed>)

<body>
```

## Phases

Work through each phase in order.

---

### Phase 0: Pre-flight

1. Resolve the target PR and repository. Run these as separate commands — a worktree-isolated session can refuse a shell block combining multiple statements (see `implement/SKILL.md`'s "Worktree isolation and shell commands" section) — and, since shell state does not persist between separate command invocations, record each command's printed output rather than relying on a `VAR=$(...)` assignment surviving into later commands:
   ```bash
   gh repo view --json owner --jq '.owner.login'
   ```
   Record the printed value as `OWNER`.
   ```bash
   gh repo view --json name --jq '.name'
   ```
   Record the printed value as `REPO`.
   - No argument: `gh pr view --json number,headRefName`
   - `<N>` given: `gh pr view <N> --json number,headRefName`

   If this fails (no PR found for the current branch, or `<N>` doesn't exist), report the error and **stop**. Otherwise record the PR number as `PR` and its branch as `HEAD_REF`. Every `$OWNER`/`$REPO`/`$PR`/`$HEAD_REF` reference in the commands below stands for these recorded values, substituted in literally — not a live shell variable, since none of these commands run in the same shell session.
2. Verify the current branch matches the PR's branch:
   ```bash
   git branch --show-current
   ```
   If it does not equal `HEAD_REF`, report "Current branch does not match PR #<PR>'s branch `<HEAD_REF>`. Check out the correct branch and retry." and **stop** — never switch branches automatically.
3. Verify the working tree is clean:
   ```bash
   git status --porcelain
   ```
   If this prints anything, report "Working tree is not clean. Commit or stash your changes before running this skill." and **stop**.
4. Record the current commit as this run's baseline, so later phases have an explicit anchor for "before this skill started" instead of relying on memory:
   ```bash
   BASE_SHA=$(git rev-parse HEAD)
   ```
5. **Decide this run's review-lock mode.** Pushing a fix triggers a fresh CodeRabbit review, and CodeRabbit's review rate limit is shared across every PR and every session on this machine — so parallel sessions must not push at the same time. `implement` Phase 6 coordinates that through a machine-wide FIFO lock (see `docs/development-workflow.md`'s "Serializing review activity across parallel sessions"), and this skill participates in the same lock — but only in one of its two contexts:
   - **`--skip-deploy-local` was passed** — this run is nested inside `implement`'s automated review loop. Record `LOCK_MODE = nested`. Take **no** lock of your own in the normal case: the outer session already holds it for the whole loop and heartbeats it around this dispatch, so a nested acquire would be a no-op at best, and a nested release would hand the lock to another queued session mid-loop while `implement` still expects to hold it. The outer session follows `implement` Phase 6 step 3's **Review lock principle.** Being rate-limited or waiting for a review is never a reason to release the lock. A question that blocks on the developer does release it (the developer may be away for hours), and the session rejoins the queue after the answer. That question rule is why four steps below release the lock in nested mode: Phase 2's "Ambiguous" stop, Phase 2's skill-edit question, Phase 4's unresolved merge conflict and Phase 4's "Provenance unclear" question each block on the developer. All but the "Ambiguous" stop re-acquire after the answer; that stop ends this run and `implement` treats it as a loop exit, so there is nothing to re-acquire for. Nothing else in a nested run releases the lock. If any of those re-acquires fails outright (a non-zero exit, or output that will not parse), handle it as Phase 4's standalone acquire does: print a one-line warning and continue without the lock, first making the extra `release-review-lock` attempt when the error JSON contains `"dispatchSucceeded": true`; the lock must never block real work. After any such re-acquire, any rate-limit expiry the outer loop recorded earlier is stale; `implement`'s **Stale rate-limit data after a (re-)acquire.** rule handles that when control returns to it, so this skill only needs to report that it re-acquired.

     One edge case this cannot detect: if the outer `implement` session's own initial `acquire-review-lock` call failed outright (see its Phase 6 step 3), it proceeds unlocked and still dispatches this skill with `--skip-deploy-local` — so `LOCK_MODE = nested` is recorded here even though no lock is actually held upstream. In that rare case, the re-acquiring question steps above and below (Phase 2's skill-edit question, Phase 4's unresolved merge conflict and Phase 4's provenance-unclear question) would take a real lock the outer session doesn't know to heartbeat or release. This is accepted as a known, bounded degradation, not a new failure mode: a lock left unmanaged this way still self-heals through the same staleness reclaim (100 minutes) that recovers any other stuck lock — it is not a permanent deadlock, just a bounded delay in the rare compound case where both this edge case and one of those pauses occur on the same run.
   - **Flag absent** — a developer ran this skill directly. Record `LOCK_MODE = standalone`. Phase 4 acquires the lock immediately before its push and releases it immediately after. The holder id is `HEAD_REF`, recorded in step 1, matching `implement`'s own branch-name convention.

   Nothing else in this skill takes the lock. Phase 1's discovery wait is passive — it only polls GitHub's own state and triggers no review — and Phase 4 is the only place this skill pushes.

---

### Phase 1: Discover unhandled comments

**Inline review threads** — query the PR's review threads via GraphQL:
```bash
gh api graphql -f query='
  query($owner: String!, $repo: String!, $pr: Int!, $after: String) {
    repository(owner: $owner, name: $repo) {
      pullRequest(number: $pr) {
        reviewThreads(first: 100, after: $after) {
          pageInfo {
            hasNextPage
            endCursor
          }
          nodes {
            id
            isResolved
            comments(first: 100) {
              pageInfo {
                hasNextPage
                endCursor
              }
              nodes {
                databaseId
                url
                path
                line
                body
                author { login }
                pullRequestReview { state }
              }
            }
          }
        }
      }
    }
  }' -f owner="$OWNER" -f repo="$REPO" -F pr="$PR" -F after=null
```
Page through both connections. Silently stopping at 100 would test the wrong "last comment" and miss a reply.

1. Pass `-F after=null` on the first request (see the review-body scan below for why).
2. While `reviewThreads.pageInfo.hasNextPage` is `true`, repeat the query with the trailing flag changed to `-f after="<reviewThreads.pageInfo.endCursor value>"`, and append the new page's threads.
3. For every thread whose `comments.pageInfo.hasNextPage` is `true`, fetch the rest of its comments, starting from that thread's `comments.pageInfo.endCursor`, and append them in order:
```bash
gh api graphql -f query='
  query($thread: ID!, $after: String) {
    node(id: $thread) {
      ... on PullRequestReviewThread {
        comments(first: 100, after: $after) {
          pageInfo {
            hasNextPage
            endCursor
          }
          nodes {
            databaseId
            url
            path
            line
            body
            author { login }
            pullRequestReview { state }
          }
        }
      }
    }
  }' -f thread="<thread id>" -f after="<comments.pageInfo.endCursor value>"
```
Repeat with each new `endCursor` until `hasNextPage` is `false`. "Last comment" below always means the last one once every page is collected.

A thread is **unhandled** if `isResolved` is `false`, its last comment's `body` does not start with `**Comment by Claude**`, **and** that last comment does not belong to a review whose `pullRequestReview.state` is `PENDING`. A pending comment belongs to a review the author has started but not yet submitted; such comments are ignored entirely — treated as if they don't exist for discovery — **even when authored by the current user**. This gives the developer a chance to finish editing before the review is submitted, and avoids posting replies against an unsubmitted review (Claude posts through the developer's own authenticated `gh` account, so author login can't distinguish these). Only inline review comments have a pending state; the top-level PR comments below post immediately and have no pending state, so their discovery rule is unchanged.

**A reply in an existing thread is unhandled work like any finding.** CodeRabbit often answers Claude's reply minutes later in the same thread. It may say the finding is not (yet) addressed, dispute a rejection, or ask a follow-up question. That reply becomes the thread's last comment, so the rule above makes the thread unhandled again. Triage it in Phase 2 like a fresh finding: fix it, or reply with a reasoned rejection or answer. Never read such a reply as closure just because the thread already carries a Claude reply. `implement`'s review loop relies on this: its `wait-for-pr-review` wait returns on such a reply and calls this skill to handle it.

**Top-level PR comments** — list the PR's conversation comments (PRs share the issue-comments endpoint):
```bash
gh api "repos/$OWNER/$REPO/issues/$PR/comments" --paginate
```
A comment is **unhandled** if its `body` does not start with `**Comment by Claude**`, and no later comment in the list that does start with `**Comment by Claude**` contains this comment's `html_url` as a backlink.

One comment is exempt regardless of that rule: **CodeRabbit's rolling review comment**, in any of three states — a **completion state** signalling that a review pass finished with nothing to act on, a **review-skipped state** signalling that CodeRabbit skipped a pass because the push held no reviewable changes, and an **in-progress state** signalling that a pass is still running. None of them carries feedback to act on, and all three get identical treatment: no reply, no backlink, no triage, and not counted as unhandled.

All three states require the comment's author login to match `coderabbit` (case-insensitive). Beyond that, what each state tests differs. While a pass runs, CodeRabbit replaces the comment's whole body with a "currently processing" banner; that body holds neither a `<!-- recent_review_status_start -->...<!-- recent_review_status_end -->` block nor a `<!-- recent_review_start -->...<!-- recent_review_end -->` section. Those appear only in the body of a pass that had nothing to act on (a pass that found something writes neither):

- **Completion state** — the `body` contains a `<!-- recent_review_start -->...<!-- recent_review_end -->` section, and a "no actionable comments" style phrase (tolerant wording, case-insensitive) matches inside either the `<!-- recent_review_status_start -->...<!-- recent_review_status_end -->` block at the top of the comment or that `recent_review` section. CodeRabbit currently writes the verdict ("No actionable comments were generated in the recent review.") in the status block, while the `recent_review` section holds the pass's configuration, commit range and file list. This is the same rule `WaitForPrReviewFiltersService`'s `completionFilter` applies in `tools/dev-workflow-cli/src/wait-for-pr-review/wait-for-pr-review-filters.service.ts`, deliberately worded identically in both places so the two can be kept in sync by inspection.
- **Review-skipped state** — the `body` contains a `<!-- This is an auto-generated comment: skip review by coderabbit.ai -->...<!-- end of auto-generated comment: skip review by coderabbit.ai -->` block, and a "no reviewable changes" style phrase (tolerant wording, case-insensitive, fenced code blocks and inline code spans stripped first) matches inside that block. CodeRabbit writes it when a push, typically a merge of `main`, held nothing it reviews ("Review was skipped as selected files did not have any reviewable changes."). Other skip reasons, such as a draft PR or an ignored title, do not match and fall through to the normal rule. Treated exactly like the completion state: exempt, no reply, and counted as clean. A body that also carries the in-progress banner is in-progress, not skipped: the in-progress test below wins. This is the same block and phrase test `WaitForPrReviewFiltersService`'s `reviewSkippedEditFilter` applies in `tools/dev-workflow-cli/src/wait-for-pr-review/wait-for-pr-review-filters.service.ts`.
- **In-progress state** — the banner replaces the whole body, so a real in-progress body carries no status block and no `recent_review` section, and none is required. As a defence, if a `recent_review` section *is* present next to the banner, the comment must itself satisfy the completion-state phrase test above (in the status block or the section), i.e. whatever pass it last describes had nothing to report. That layout has not been observed in practice; the guard protects against a comment that shows a new pass's "currently processing" banner while a stale `recent_review` section from an older, still-unaddressed pass sits alongside it: such a comment must not be masked, so it falls through to the normal rule below instead (see the escape-hatch sentence after these bullets), where its leftover findings can still be discovered. Given that guard, the whole `body` (with fenced code blocks and inline code spans stripped first, the same code-span caution `WaitForPrReviewService` applies before matching its own rate-limit and comment-update-failure phrases — a real false positive there, on PR #399, came from an unrelated phrase quoted inside a code span) matches a "currently processing new changes" style phrase (tolerant wording, case-insensitive). Match on that core phrase rather than CodeRabbit's full sentence: every captured revision carried the same sentence ("...This may take a few minutes, please wait..."), but its punctuation and trailing text are the part most likely to be reworded, and the core phrase is the stable part.

CodeRabbit edits this one comment in place across passes, so it reappears on every run — replying to it would add a fresh boilerplate comment each time for a pass that reported nothing. Withholding the reply while it holds *in-progress* content matters for a second, stronger reason: a reply records a backlink to the comment's `html_url`, and the backlink rule above would then treat that comment as handled forever. Because CodeRabbit later rewrites that same comment (same `id`/`html_url`) with the finished pass's real findings, those findings would be silently invisible to every later run. A pass that *did* find something matches none of the states' phrases, so it still falls through to the normal rule above (and to the inline-thread and review-body scans), unchanged.

Recognizing the in-progress state also changes how this phase concludes — see the wait rule at the end of this phase before reporting that nothing is unhandled.

**Review body findings** — a submitted review's own `body` text can carry findings that exist nowhere else. When a reviewer (e.g. CodeRabbit) has a finding it cannot anchor to a line in the diff — such as an "outside diff range" observation — GitHub gives it no inline comment to attach to, so the finding only ever appears in the review body, invisible to both scans above. Fetch every review on the PR:
```bash
gh api graphql -f query='
  query($owner: String!, $repo: String!, $pr: Int!, $after: String) {
    repository(owner: $owner, name: $repo) {
      pullRequest(number: $pr) {
        reviews(first: 100, after: $after) {
          pageInfo {
            hasNextPage
            endCursor
          }
          nodes {
            id
            url
            state
            body
            author { login }
            submittedAt
          }
        }
      }
    }
  }' -f owner="$OWNER" -f repo="$REPO" -F pr="$PR" -F after=null
```
For the first page, pass `-F after=null` exactly as shown — `-F`'s magic type conversion sends GraphQL's actual `null`, whereas `-f after=""` would send the string `""`, which some connections reject as an invalid cursor. If the response's `pageInfo.hasNextPage` is `true`, repeat the query with the trailing flag changed to `-f after="<pageInfo.endCursor value>"` — substituted literally, the same way `$OWNER`/`$REPO`/`$PR` are — and append the new page's `nodes` to the ones already collected; stop once `hasNextPage` is `false`. A PR rarely accumulates more than 100 submitted reviews, but silently truncating at exactly 100 would reintroduce the same silent-miss failure this scan exists to prevent, just at a larger scale — so treat every page as mandatory, not an optimization. Once every page is collected, discard any node whose `state` is `PENDING` — an unsubmitted review the author is still editing, excluded for exactly the same reason as the pending inline comments above — and any node whose `body` is empty or whitespace-only. Everything that survives is a candidate, judged below.

Deciding whether a candidate body actually contains findings is a **semantic judgment — read the body and decide; do not pattern-match on section headings or apply a regex.** Most of a review body is not a finding: run configuration, an "Actionable comments posted: N" summary, autofix links, files-skipped notices. Findings the same review also posted inline are already covered by the `reviewThreads` scan above, and must not be counted twice here. There is no reliable mechanical marker for "this section is a genuinely new finding" that generalizes across reviewers or survives a bot rewording its own output, so read each candidate `body` and judge whether it describes concrete findings **not** already surfaced by that review's inline threads or by a top-level comment. A body that is only boilerplate — for example a `COMMENTED` review whose body is just an empty diff-scan summary — is not unhandled: skip it silently, exactly as an empty result from the other scans produces no items.

A review body is not a comment thread, so there is no per-review reply endpoint Claude could have replied into and no `isResolved` flag to read. Reuse the top-level-comment convention instead: a review's findings are **unhandled** unless a top-level PR comment — from the same `issues/$PR/comments` listing fetched above — has a `body` that starts with `**Comment by Claude**` and contains that review's `url` (e.g. `https://github.com/<owner>/<repo>/pull/<pr>#pullrequestreview-<id>`) as a backlink, matching the full URL rather than a prefix of a longer review's URL (`#pullrequestreview-123` is a substring of `#pullrequestreview-1234` and must not match it). This is the identical rule already applied to top-level comments, matched against a review's `url` instead of a comment's `html_url`.

One review body can hold several distinct findings, at different severities and in different files. Bundling them into a single triage item would force one classification and one reply across findings that may deserve different treatment — one fixed, one rejected — so **each distinct finding in an unhandled review body becomes its own discovery item**, at the same granularity the two scans above produce: file and line if the body states them, the description, and the severity if stated. Record on every extracted item which review it came from (that review's `url`); Phase 5 needs this to group findings back together when replying.

**Failing CI checks** — list the check-runs on the PR's current HEAD commit and keep anything that isn't a clean success, excluding the `gatekeeper` rollup. Run these as separate commands, for the same reason as Phase 0 step 1 above:
```bash
gh api "repos/$OWNER/$REPO/pulls/$PR" --jq '.head.sha'
```
Record the printed value as `HEAD_SHA`, the same way as `OWNER`/`REPO` above: substitute it literally into the command below — `$HEAD_SHA` is not a live shell variable, since these two commands do not run in the same shell invocation.
```bash
gh api "repos/$OWNER/$REPO/commits/$HEAD_SHA/check-runs" --jq '.check_runs[] | select(.conclusion != null and .conclusion != "success" and .conclusion != "skipped" and .conclusion != "neutral" and .name != "gatekeeper")'
```
Each non-passing check (`lint`, `typecheck`, `test`, `format`, `docker-build`, `schemaspy-build`, `migration-changes`, or `migration-check` — with `conclusion` such as `failure`, `timed_out`, `cancelled`, or `action_required`) becomes one unhandled item. Matching on "not a success" rather than only `"failure"` keeps discovery in sync with what actually turns `gatekeeper` red (its guard fails on `failure` *or* `cancelled`, and other non-success conclusions are just as broken) — except `neutral`, excluded alongside `skipped` for the same reason `finish-renovate-pr/SKILL.md` treats it as non-blocking: a `neutral` conclusion signals a check that opted out of pass/fail, not one that broke. `gatekeeper` is excluded deliberately — it is only a rollup of the other jobs, not an independently fixable failure. Check-runs are scoped to the PR's current head commit (fetched from the server rather than assumed from local `HEAD`, since local `HEAD` may not match what was actually pushed), so any non-passing check found this way is inherently unhandled: a new push always produces fresh check-runs, and no prior-attempt tracking is needed (unlike comments). Record each check's `name` and its `id` — for GitHub-Actions-generated check-runs, this `id` **is the Actions job id**, used to fetch the job's log below.

If a relevant check-run for the current HEAD is still `in_progress` or `queued` (not yet concluded), wait and poll briefly rather than treating it as absent — a not-yet-finished check is not the same as a passing one.

If all four scans find nothing unhandled, how this phase concludes depends on whether CodeRabbit's rolling comment was found in the **in-progress state** (see the exemption rule above):

- **No in-progress state** — report "No unhandled review comments or failing CI checks found." and **stop** — skip the remaining phases. The review-body scan counts here like any other: it must have produced zero extracted findings for this early exit to apply.
- **In-progress state present** — do not finalize that clean verdict yet: the scans may simply have run in the window between a push and CodeRabbit finishing its pass, in which case findings may exist but have not been written yet. Wait for the pass, the same way a still-`in_progress`/`queued` check-run is waited on above. Re-run the top-level-comments listing used by that scan:
  ```bash
  gh api "repos/$OWNER/$REPO/issues/$PR/comments" --paginate
  ```
  every **15 seconds**, for at most **2 minutes** total, and re-test that same CodeRabbit comment's whole `body` on each poll (per the in-progress state's whole-body match above).
  - **It stopped matching the in-progress phrase within the window** — the pass finished, resolving either to the completion state or to a rewrite carrying real findings. Redo the whole of Phase 1 from the top against this fresh state, and continue from that rerun's result normally. The rerun may now surface genuine unhandled items, or may now legitimately reach the clean verdict above. This wait fires **at most once** per `handle-pr-reviews` run: if that rerun's own scan again finds nothing else unhandled and the comment still in the in-progress state — for example a further pass already started — do not wait a second time; go straight to the timeout branch below and report it. If the rerun instead surfaces a genuine unhandled item alongside the in-progress state, that is not this case — proceed to the listing below as normal, the same as any other run that found something.
  - **The wait ends with the marker still showing** (the 2-minute bound elapsed, or the rerun cap above was hit) — report "CodeRabbit's review is still in progress after waiting for it to finish; no other unhandled review comments or failing CI checks were found, but a review may still be forthcoming." and **stop**, skipping the remaining phases exactly as the clean verdict does. The wording differs deliberately: it is what lets the developer — and `implement`'s automated review loop — tell this outcome apart from a genuinely clean one. `implement`'s loop matches this message's exact text to distinguish it from a clean verdict — not to exit on it, but to treat it as a reason to keep waiting: the loop's own much longer wait budget exists to absorb a review that's still mid-progress, so it falls through to another iteration instead of stopping.

This wait applies only when the in-progress state is the **sole** obstacle to a clean verdict. If any scan found an unhandled item, or any CI check is failing, continue to the listing below immediately — no wait is introduced on that path.

Otherwise, list every unhandled item for the developer (surface, file/line if applicable, author, short excerpt) before continuing to Phase 2. Findings extracted from review bodies are listed alongside the inline-thread and top-level-comment items, tagged with the surface "review body" so the developer can tell them apart at a glance.

---

### Phase 2: Triage each unhandled item

Process items in the order discovered. For each item:

1. Read its full context — for an inline thread, every comment in the thread in order; for a top-level comment, the comment itself; for a review-body finding, the extracted finding text plus the surrounding review body it came from, for context; for a failing CI check, the failing job's log (fetch it with `gh api "repos/$OWNER/$REPO/actions/jobs/<check_run_id>/logs"`, where `<check_run_id>` is the id recorded during discovery).
2. Classify it:
   - **(a) Needs a code change** — **REQUIRED SUB-SKILL:** Use `superpowers:test-driven-development`: write the failing test, implement the fix, run `pnpm verify` from the repo root, then commit. **One commit per addressed item** — never bundle unrelated items into one commit just because they're being handled in the same run. A single commit may address more than one item only when they share the same fix (e.g. the same rationale applied to two near-identical locations, like a parallel edit in two modes of the same skill). The commit message references the item(s) addressed. A **failing CI check** is always classification (a): fetch its failing log (`gh api "repos/$OWNER/$REPO/actions/jobs/<check_run_id>/logs"`), diagnose the failure with `superpowers:systematic-debugging`, fix it under `superpowers:test-driven-development`, and make one commit per failing check (consistent with the one-commit-per-item rule above). There is no comment thread to answer or suggestion to reject for a CI item. An item (comment or CI failure) whose fix is an edit to a skill under `.claude/skills/` is still classification (a), with no failing test to write for a text edit: this controller session makes the edit, never a dispatched subagent, and asks the developer with `AskUserQuestion` first only if the edit changes what the workflow does (adds, removes or loosens a gate, a pause or an autonomy rule), has more than one reasonable way to be corrected, or is refused by the harness (see "Keeping skills current" in `docs/development-workflow.md`). If Phase 0 step 5 recorded `LOCK_MODE = nested`, release the review lock (`node tools/dev-workflow-cli/dist/main.js release-review-lock $HEAD_REF`, retrying once if it doesn't confirm `{"released": true}` before proceeding anyway) immediately before asking, and re-acquire it (`node tools/dev-workflow-cli/dist/main.js acquire-review-lock $HEAD_REF`, via `Bash` with `run_in_background: true`) once the developer has answered, waiting for its `{"acquired": true}` completion notification before the next skill-edit question or the push, exactly as Phase 4's "Provenance unclear" question does; in `LOCK_MODE = standalone` no lock is held yet.
   - **(b) Is a question** — draft an answer. No code change.
   - **(c) Is a suggestion to reject** — **REQUIRED SUB-SKILL:** Use `superpowers:receiving-code-review` to evaluate it (verify against the actual codebase, check YAGNI, no performative agreement) before drafting the rejection reasoning.
   - **(d) Is a pure acknowledgement** — only an inline-thread reply qualifies: the thread's last comment merely confirms or thanks (for example "Thanks, confirmed", "Looks good now") and raises no remaining finding, question or objection. Post no reply — an answer would only invite another acknowledgement and keep the thread unhandled forever — and resolve the thread in Phase 5 instead. When in doubt whether the reply holds anything still open, it is not (d): classify it as (a), (b) or (c).
   - **Ambiguous** — if the right classification or fix approach genuinely isn't clear (a skill edit whose only open question is which of several reasonable corrections to make is not ambiguous in this sense: ask about it as (a) describes and finish it in this run), **stop triaging further items now**: report which item is ambiguous and why, and wait for the developer's direction on it before triaging it or any item not yet reached. Do not skip or guess. Proceed to Phase 3 with whatever items were already triaged before this one — their fixes, rejections, and answers still get verified, pushed, and replied to in the phases below; only the ambiguous item and anything after it in discovery order are left for a future run. If Phase 0 step 5 recorded `LOCK_MODE = nested`, release the review lock, per the question rule in Phase 0 step 5 (`node tools/dev-workflow-cli/dist/main.js release-review-lock $HEAD_REF`), retrying once if it doesn't confirm `{"released": true}` before proceeding anyway (see `implement`'s step (b) for the full reasoning), after Phase 5's replies for the already-triaged items, immediately before this skill's final report on the ambiguous item and stopping — the outer `implement` session is the one holding it, and an indefinite wait for developer direction here must not hold it hostage. Do not re-acquire it afterward: this stop ends this skill's own run, and `implement`'s own exit-check logic treats it as a loop-exit condition, so cleanup/continuation from here is `implement`'s job, not this skill's. In `LOCK_MODE = standalone`, no lock is held yet at this point, so there is nothing to release.
3. Record the outcome (fixed / rejected / answered / resolved without reply for (d)) and draft the reply text used in Phase 5.

---

### Phase 3: Verify and self-review

Skip this phase if no fix commits were made in Phase 2.

1. Run `pnpm verify` from the repo root.
2. **REQUIRED SUB-SKILL:** Use `superpowers:requesting-code-review` over only the new fix commits made in this run (`git diff $BASE_SHA..HEAD`, i.e. since the PR's tip recorded in Phase 0) — not the PR's full branch history.
3. Fix any findings, re-run `pnpm verify`. Repeat until the review is clean and `pnpm verify` passes.

---

### Phase 4: Push

Skip this phase if no commits were made in Phase 2 **and** the branch has no unpushed commits (`git rev-list --count @{u}..HEAD` prints `0`). A commit left behind by an earlier failed push is part of this run's baseline, so without this second condition a retry that makes no new fix commits would skip the push and could reply about fixes the PR still lacks.

**Sync with `main`.** Bring the branch up to date with `main` before pushing (merge, never rebase — see `CLAUDE.md` "Keeping a branch in sync with main"). This runs once here, right before the push — not per-item within Phase 2's loop, and not gated on first checking whether `main` moved (merging an up-to-date `main` is a harmless no-op).
```bash
git fetch origin main
git merge origin/main
```
- **Clean merge** (no conflicts): run `pnpm verify` from the repo root. If it fails, fix the regression the merge introduced, commit, and continue. If it passes, continue directly.
- **Conflict:** attempt an automated resolution — read both sides of each conflicting hunk, resolve, then run `pnpm verify`. If the correct resolution isn't clear from the diffs, or `pnpm verify` doesn't come back clean afterward, **stop**, report the conflicting files, and wait for the developer to resolve manually before continuing. If Phase 0 step 5 recorded `LOCK_MODE = nested`, the outer `implement` session is holding the lock with no heartbeat during this indefinite wait, so release it (`node tools/dev-workflow-cli/dist/main.js release-review-lock $HEAD_REF`, retrying once if it doesn't confirm `{"released": true}` before proceeding anyway) immediately before waiting, and re-acquire it (`node tools/dev-workflow-cli/dist/main.js acquire-review-lock $HEAD_REF`, run via `Bash` with `run_in_background: true` like the provenance-unclear case below) once the developer has resolved the conflict and this step continues. In `LOCK_MODE = standalone` no lock is held yet, so nothing needs to happen.

Before pushing, run the **pre-push main-checkout check**: verify nothing was accidentally left in the **main checkout** (the repo's primary working tree, distinct from this worktree) — the usual cause is a subagent dropping its `cd <worktree>` prefix and editing/committing against `main`. This depends on `tools/dev-workflow-cli` already being built — the "Sync with `main`" step above always runs `pnpm verify` first, which builds it, so no separate build command is normally needed here; if that build failed, build just this package first: `pnpm --filter @blood-bowl-tracker/dev-workflow-cli... run build`.

```bash
node tools/dev-workflow-cli/dist/main.js check-main-stray
```

This prints JSON. If it prints `{"isWorktree": false}`, work is happening in place — **skip this check**. Otherwise it prints:

```json
{
  "isWorktree": true,
  "uncommittedFiles": [{ "status": " M", "path": "path/to/file" }],
  "strayCommits": [{ "sha": "abc1234", "subject": "commit subject" }]
}
```

`status` is the raw 2-character `git status --porcelain` code (e.g. `" M"`, `"??"`, `"A "`) — needed below to tell a restorable edit apart from an untracked file. If both arrays are empty, there is nothing stray — proceed to the push. Run this via the CLI rather than `git -C "$MAIN_ROOT" ...` directly: the harness blocks a worktree-isolated session from running git against another checkout, even read-only, so the inline form this replaces could not actually execute here.

- For each stray item, decide whether it is **already part of this worktree's work**:
  - **Uncommitted edit on main** (an entry in `uncommittedFiles`) — the same content is already committed on the worktree branch (restoring the file on main would lose nothing). Compare the main checkout's working-tree content for the affected paths against the worktree branch's committed content.
  - **Committed on main** (an entry in `strayCommits`) — the commit's patch is already present on the worktree branch (cherry-pick-equivalent — `git cherry` / patch-id match, or the identical diff already committed here).
- Act on each item. Cleanup runs against the main checkout, so first resolve its path:
  ```bash
  node tools/dev-workflow-cli/dist/main.js resolve-main-root
  ```
  and use the printed `mainRoot` value as `<main-root>` below.
  - **Already in the worktree** → safe to clean up on main automatically. For an `uncommittedFiles` entry whose `status` starts with `?` (untracked — `git restore`/`checkout --` is a no-op on these), delete it directly: `rm "<main-root>/<path>"`. For every other status code, use `git -C "<main-root>" restore <paths>` (or `git -C "<main-root>" checkout -- <paths>`); reset the redundant stray commits the same way. Report what was cleaned. If the `git -C "<main-root>" ...` command itself is refused by the harness (worktree isolation), do not silently skip cleanup — print the exact command to the developer and ask them to run it themselves, e.g. by typing `! <command>` in their prompt (which runs it in their own session and returns its output into the conversation).
  - **Provenance unclear** (not found in the worktree) → **never auto-discard**. Surface the paths / commit summaries and ask the developer via `AskUserQuestion` how to proceed — the change may be their own unrelated work. If Phase 0 step 5 recorded `LOCK_MODE = nested`, this pre-push check runs while the outer `implement` session is already holding the lock, with no heartbeat during this indefinite wait for a developer answer — release it (`node tools/dev-workflow-cli/dist/main.js release-review-lock $HEAD_REF`), retrying once if it doesn't confirm `{"released": true}` before proceeding anyway (see `implement`'s step (b) for the full reasoning), immediately before asking, and re-acquire it (`node tools/dev-workflow-cli/dist/main.js acquire-review-lock $HEAD_REF`, rejoining the queue) immediately after the developer answers and this step continues, since this skill's own later Phase 4 steps (including its own acquire-before-push below) depend on the lock being available again. Run the re-acquire via `Bash` with `run_in_background: true` and read its result from the harness's completion notification, exactly as the acquire block below this one does — it has no default timeout and can wait far longer than a foreground call allows. In `LOCK_MODE = standalone`, no lock has been taken yet at this point, so nothing needs to happen here — the acquire block below already handles that case.

**Acquire the review lock — standalone runs only.** If Phase 0 step 5 recorded `LOCK_MODE = nested`, skip this and the release below entirely; the outer `implement` session already holds the lock. Otherwise take it now:

```bash
node tools/dev-workflow-cli/dist/main.js acquire-review-lock $HEAD_REF
```

`$HEAD_REF` stands for the branch recorded in Phase 0 step 1, substituted literally — these commands do not share a shell session.

This deliberately sits *after* the "Sync with `main`" step above and *before* the push: that sync step can stop and wait for the developer to resolve conflicts by hand, and holding a machine-wide lock across an unbounded human wait would stall every other session.

The command enqueues this session and polls internally every 30 seconds until the lock is free, staying silent until it prints `{"acquired": true, "waitedMs": <n>}`. It has no default timeout — waiting quietly is the point. Run it via `Bash` with `run_in_background: true` and read its result from the harness's own completion notification: it can wait far longer than a foreground `Bash` call allows. Report a one-line status from `waitedMs`. If it fails outright — non-zero exit, or output that will not parse — print a one-line warning and continue with the push anyway, and skip the release below too; the lock must never block real work.

**If that failure's error JSON contains `"dispatchSucceeded": true`**, the lock *was* actually taken on disk before whatever failed afterwards. The CLI already attempts its own release for that case; make one more attempt here, before the push, as an independent safety net:

```bash
node tools/dev-workflow-cli/dist/main.js release-review-lock $HEAD_REF
```

Ignore its outcome entirely — `{"released": false}` simply means the CLI's own cleanup got there first, which is the normal case, and a non-zero exit here needs no second warning. If the field is absent — missing, or output that will not parse at all — nothing was ever acquired, so skip this extra release. Either way the warn-and-continue-unlocked handling above is unchanged.

Then push every new commit together in a single push — a single push sending multiple commits is normal and expected; do not squash or combine Phase 2's separate per-item commits into one before pushing:
```bash
git push
```

**Release the review lock — standalone runs only.** Immediately after the push command returns, hand the lock to whichever session is next in the queue:

```bash
node tools/dev-workflow-cli/dist/main.js release-review-lock $HEAD_REF
```

Release it whether or not the push itself succeeded: the lock exists to serialize review-*triggering* pushes, and a push that failed triggered none. It prints `{"released": true}`. A non-zero exit, or `{"released": false}`, is a one-line warning and never a stop — everything after this point (the self-assign, the replies, the `deploy-local` offer) triggers no review, so there is nothing left in this run worth holding the lock for.

**If the push failed**, skip the self-assign below and post no reply in Phase 5 for any item fixed by a commit that did not reach the remote, since a reply would claim a fix the PR does not contain. Replies for rejected and answered items depend on no commit and may still be posted. Leave the unpushed commits in place for the developer or the next run to push, and report the failed push in Phase 7.

After the push succeeds, self-assign the PR so it shows who pushed the fixes:
```bash
gh pr edit "$PR" --add-assignee @me
```
Use `--add-assignee` (not `--assignee`) so any existing assignees are preserved — this covers pushing fixes to someone else's PR, or resuming your own after a gap. If this command fails, print a one-line warning and **continue** — this step is supplementary to the push that already succeeded, so it must not block the rest of the skill (matching the warn-and-continue pattern used for other post-push, best-effort steps here, such as the `deploy-local` offer below).

---

### Phase 5: Reply to items

For every item processed in Phase 2 with an outcome (fixed, rejected, or answered — **not** an item that triggered an ambiguity stop in step 2's Ambiguous branch), post its reply:

- **Inline thread:** reply to the thread's latest comment so it threads correctly in GitHub's UI, using that comment's `databaseId` (the numeric REST id — not the GraphQL node `id`):
  ```bash
  gh api "repos/$OWNER/$REPO/pulls/$PR/comments/<comment's databaseId>/replies" -f body="**Comment by Claude**

  <reply text>"
  ```
- **Pure acknowledgement (Phase 2 (d)):** post no reply. First re-read the thread's last comment (for example `gh api graphql` on the thread's node `id` with `comments(last: 1)`), because CodeRabbit may have answered again while the fixes were pushed. Resolve the thread, using the node `id` recorded during discovery, only when that comment is still the acknowledgement Phase 2 classified; if a newer comment exists, leave the thread open for the next run's triage. A reply can still land between that re-read and the mutation, so re-read the last comment once more right after resolving: if it is no longer the acknowledgement, reopen the thread (`mutation($thread: ID!) { unresolveReviewThread(input: {threadId: $thread}) { thread { isResolved } } }`) so the next run triages it. A reply posted after that second read is the only remaining window. Resolved threads are excluded by discovery and by `wait-for-pr-review`, which is what ends the exchange:
  ```bash
  gh api graphql -f query='mutation($thread: ID!) { resolveReviewThread(input: {threadId: $thread}) { thread { isResolved } } }' -f thread="<thread id>"
  ```
- **Top-level comment:** post a new top-level comment with a backlink to the original:
  ```bash
  gh api "repos/$OWNER/$REPO/issues/$PR/comments" -f body="**Comment by Claude** (re: <original comment's html_url>)

  <reply text>"
  ```
- **Review body findings:** post **one** aggregated top-level comment for the whole review, not one per finding — a separate comment per finding would post as many new top-level comments as the review had findings, which reads as spam for what was a single review. Post it only once **every** finding belonging to that review body has an outcome from Phase 2 and, where applicable, has been verified and pushed in Phases 3–4:
  ```bash
  gh api "repos/$OWNER/$REPO/issues/$PR/comments" -f body="**Comment by Claude** (re: <the review's url>)

  <one paragraph per finding, each led by that finding's file/line — or a short quoted phrase if no line applies — so a review with several findings stays legible, followed by the same reply-content rules as any other item>"
  ```
  Use the review's `url` recorded during discovery — the next run's review-body scan looks for exactly that backlink to decide the **entire review** is handled, so this comment must never be posted until every one of that review's findings has an outcome. If Phase 2's Ambiguous stop was triggered on a finding that came from this review body, **do not post the aggregated comment for that review at all this run** — not even for the findings from it that were already triaged before the ambiguous one. Posting a partial reply would still write the review's `url` as a backlink, which the next run's discovery would then read as proof the whole review is handled, permanently hiding the untriaged finding (and anything after it) exactly the way the missed findings on PR #395 first happened. Leave the review without a backlink instead, so the next run's review-body scan rediscovers and re-extracts all of its findings; any fix commits already made this run for that review's other findings remain in the codebase, and the next triage pass will recognize them as already resolved rather than redo the work. This is stricter than the exclusion rule used for a standalone ambiguous inline or top-level item, precisely because those each have their own independent handled state and a review's findings share one.
- **Failing CI check:** there is no comment thread to reply to, so post a new top-level PR comment (no backlink — there is no original comment to reference):
  ```bash
  gh api "repos/$OWNER/$REPO/issues/$PR/comments" -f body="**Comment by Claude**

  <reply text>"
  ```

Reply content:
- Fixed items reference the commit's short SHA and summarize the change.
- Rejected items state the technical reasoning plainly — no performative agreement, no thanks (see `superpowers:receiving-code-review`).
- Answered items just answer the question.
- CI-failure items name the check that failed (e.g. `lint`, `format`), summarize the diagnosis, and reference the fixing commit's short SHA.
- Review-body findings get one paragraph each inside the single aggregated comment, led by that finding's file/line (or a short quoted phrase if no line applies) so multiple findings stay distinguishable, then following the rule above for its own outcome — fixed paragraphs reference the fixing commit's short SHA, rejected paragraphs state the reasoning plainly, answered paragraphs just answer.

---

### Phase 6: Local deploy

Skip this phase if `--skip-deploy-local` was passed on invocation (see "Invocation" above) — then report the skip and its reason in Phase 7.

Skip this phase if no commits were made in Phase 2.

These two skip conditions are independent: either one on its own is reason enough to skip the phase, and neither depends on the other.

**REQUIRED SUB-SKILL:** Use the `deploy-local` skill to offer the developer a local look at the change. `deploy-local` asks up front which of its twelve actions to perform — deploy the stack, restore a database backup, run the full import of a scratch-built database, run the manual import before and/or after the other importers, run the BBL import, run the TP import, run the match-event, player, race or star player review tool, generate a SchemaSpy diagram — in any combination; selecting none is valid and means no action is taken. Do not ask the developer separately before invoking it.

---

### Phase 7: Summary

Report to the developer: counts of items fixed / rejected / answered / resolved without a reply / left unhandled (the ambiguous item, plus anything after it in discovery order that triage never reached), whether anything was pushed, and the PR URL. Findings extracted from review bodies are counted in these same tallies alongside inline-thread, top-level-comment and CI items — there is no separate per-surface count.

If this run was nested (`LOCK_MODE = nested`) and released and re-acquired the review lock around a developer question, say so explicitly in the summary: `implement` relies on that report to discard its recorded rate-limit expiry.

If Phase 6 was skipped because `--skip-deploy-local` was passed, say so and why — e.g. "Local deploy: skipped (`--skip-deploy-local`) — running under `implement`'s automated review loop." A Phase 6 skipped because no commits were made needs no such line; that is already implied by reporting that nothing was pushed.

**Skill ends** — human review of the pushed changes and replies happens outside this workflow. Once the developer confirms the PR has merged, use the `wrap-up` skill to verify the merge and clean up local state.

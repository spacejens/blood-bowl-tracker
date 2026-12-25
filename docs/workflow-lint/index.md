# workflow-lint

`tools/workflow-lint` holds the repo's checks on its GitHub Actions workflows:
a NestJS CLI application that fails the build when a workflow references a
remote action by a tag or branch instead of a full commit SHA, or pins one
without a version label. A tag can be
re-pointed by the action's maintainers, or by anyone who compromises their
account, and the deploy and backup workflows hold production credentials; a
SHA cannot change, so the code those workflows run only changes through a
reviewed change in this repo. Renovate keeps the pins current (see the
Renovate notes in
[development-workflow.md](../development-workflow.md#code-hygiene)); this check
makes sure a pin cannot silently regress to a tag.

The package also holds unit tests for the backup workflows' required-settings
pre-flight step (see
[Backup pre-flight tests](#backup-pre-flight-tests)).

## What it checks

Every `*.yml` / `*.yaml` file directly under the repo root's
`.github/workflows/` is parsed as YAML, and every `uses:` value GitHub
resolves is checked: step-level (`jobs.<job>.steps[].uses`) and job-level
reusable workflows (`jobs.<job>.uses`). The directory is located from the
package's own location, so the check targets the checkout or worktree it was
built in, whatever the working directory.

| Reference | Result |
| --- | --- |
| Local path (`./.github/actions/setup`, `./.github/workflows/x.yml`) | Pass |
| `owner/repo[/path]@<40 lowercase hex characters>` with a version label (below) | Pass |
| The same with no label, or a label that is not a version of at least two parts | Fail |
| `docker://image[:tag]@sha256:<64 lowercase hex characters>` | Pass |
| A tag (`@v7`, `@1.6`), a branch (`@main`), no ref, a short or uppercase SHA, a Docker image without a digest | Fail |

A workflow file that does not parse as YAML also fails, and so does a
directory that contains no workflow files at all (a mis-resolved path must not
pass silently). The check also fails closed on YAML it cannot follow: an alias
to an undefined anchor, a merge key (`<<`) and an alias used as a mapping key
all fail, so list such `uses:` values explicitly.

A remote action pinned by SHA must also name its release in a comment on the
same line: a tag of at least two parts (`# v7.2.0`, or `# 1.6` for an action
that publishes no third part), optionally with a prerelease suffix
(`# v7.2.0-beta.1`). A missing comment or a bare major (`# v7`)
fails. Renovate tracks what the label says, and under a moving tag it proposes
digest-only updates, which carry no release date and so never pass its minimum
release age. An action that publishes no such tag, or only prefixed ones such
as `bundle-v2.1.0`, is deliberately unsupported. Write the step in block style:
a comment after a flow mapping (`- { uses: ... } # v1.2.0`) is not read as its
label.

The check does not contact GitHub, so it cannot tell whether the label matches
the SHA, or whether a two-part tag such as `v7.2` is itself a moving one;
`code-hygiene` checks both.

The pinned form this repo uses keeps the version readable as a trailing
comment, which Renovate keeps in sync with the SHA (local paths and Docker
digests need none):

```yaml
- uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
```

## Running it

It runs as part of `pnpm lint` (and so `pnpm verify` and CI's lint job). To
run it alone from the repo root:

```bash
pnpm run lint:workflows
```

That builds the package and runs `node tools/workflow-lint/dist/main.js check`.
On success it prints a JSON summary (`filesChecked`, `usesChecked`, and an
empty `problems` list) and exits 0. Otherwise it prints one line per problem
on stderr, then a JSON error, and exits 1:

```text
.github/workflows/ci.yml:17: 'actions/checkout@v7' is not pinned to a full 40-character commit SHA
```

Nothing is auto-fixable, so `pnpm lint:fix` does not run it. To pin an
action, pick its full release tag for the comment and resolve that tag's commit
with
`gh api repos/<owner>/<repo>/git/ref/tags/<tag> --jq '.object.type+" "+.object.sha'`
(dereference it once more via `git/tags/<sha>` if the type is `tag`).

## Backup pre-flight tests

`backup-production.yml`, `verify-backup.yml`,
`check-backup-freshness.yml` and the `migration-check` job in `ci.yml` each
run a "Check required settings" step before their first `backup-cli` step. It fails the run with an error naming the job's
GitHub environment and every empty setting the job needs (see
[Database backups](../discord-bot/production-backups.md#missing-required-settings)).
`src/preflight/backup-storage-preflight.spec.ts` reads all four real
workflow files and, for each, checks that the step:

- runs before the first step that invokes `backup-cli`;
- names the same environment as the job's `environment:`;
- reads each setting from the same place as the `backup-cli` steps that use
  it;
- when its script is run with `bash`, fails naming every setting and the
  unconfigured environment when all are empty, fails naming only the empty
  one when one is empty, and succeeds with no output when all are set.

Those tests read a job through `WorkflowJobReaderService`, which parses the
YAML with `yaml` and checks its shape with zod: a step field or env value
that is not a string is left out rather than failing the read.

`src/preflight/backup-alert-callers.spec.ts` also checks that every job
calling `backup-alert.yml` passes a `kind` and `command` that
`backup-cli` knows. The allowed kind ids are repeated in the spec,
because this package does not depend on `backup-cli`. It also checks
that `backup-alert.yml` sets `continue-on-error` for `resolve-alert` only, so
a failed resolve cannot fail the calling backup run (which gates
verification) while a failed raise still does. That keeps the setting from
being lost or widened; it cannot show how GitHub Actions treats the job at
runtime.

These run with the package's unit tests (`pnpm test`), not with
`pnpm run lint:workflows`.

## Development

Its entrypoint runs on [cli-shared](../cli-shared/index.md)'s `runCli`
subcommand dispatcher.

```bash
pnpm --filter @blood-bowl-tracker/workflow-lint run test        # unit tests with coverage
pnpm --filter @blood-bowl-tracker/workflow-lint run test:watch  # unit tests in watch mode
pnpm --filter @blood-bowl-tracker/workflow-lint run verify      # build + lint + typecheck + format + test
```

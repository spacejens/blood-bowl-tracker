# Applying batches

The commands that apply the batches, the order to run them in, and how that is
tested. [Batches](batches.md) describes what a batch is and how to add one.

## Commands

Run from `tools/import-manual/` after building the tool
(`pnpm --filter @blood-bowl-tracker/import-manual run build`):

```bash
node dist/main.js apply                          # apply every unrecorded batch, in number order
node dist/main.js apply <batch-name>             # apply exactly that one batch
node dist/main.js mark-applied <batch>...        # record batches without importing
node dist/main.js <directory>                    # ad hoc import, records nothing
```

`apply` reads the tool's own `data/batches/` whatever the working directory.
`<batch-name>` is the exact directory name (`apply 001-initial-seed`). Each
run:

1. checks every recorded batch still exists with the content it was recorded
   with, and fails otherwise;
2. for `apply <batch-name>`, skips the batch if it is already recorded;
   otherwise fails while any lower-numbered batch is unrecorded, naming them:
   apply them first, or `mark-applied` them if the database already holds
   their data;
3. imports each unrecorded batch (all of them, or the one named) in number
   order, printing `Skipped batch <name> (already applied).` or
   `Applied batch <name>.`;
4. records a batch only when it imported with zero errors. The first batch
   with errors is left unrecorded and no later batch is attempted, since later
   batches may depend on it; fix the cause and run the command again — every
   write is an idempotent upsert, so re-importing the batch is safe. On such a
   failure stderr also prints the hint "On a fresh database apply the first
   batch, run the BBL and TP importers, apply the rest, then run the BBL and
   TP importers again."

On success the last line is `Imported <N> record(s) successfully.`; collected
errors are printed one per line under `Import completed with <N> errors:`,
followed by which batch was left unrecorded, and the tool exits non-zero. An
unexpected failure (unreachable API at the start of the run or when a batch is
recorded, malformed file, a changed applied batch,
an invalid batch name, duplicate batch numbers, `apply` of an unknown batch or
past an unrecorded lower one, `mark-applied` with no names or an unknown name)
is printed as `Import failed:`. An API that stays unreachable for three
requests in a row during the per-record writes of a batch or of a directory
import instead stops the run early with exit 3 (see
[import](../import/index.md)'s early abort).

`mark-applied` records the named batches with their current content hashes
without importing anything, for a database that already holds their data. A
batch already recorded with the same content is reported and left alone. It
does not check batch order: mark every lower-numbered batch the database holds,
because a later plain `apply` imports any batch still unrecorded.

Passing a directory instead imports that directory ad hoc and records nothing
— useful for trying out data before it becomes a batch.

## Operating procedure

- **Scratch database:** `apply 001-initial-seed`, the BBL importer, the TP
  importer, a plain `apply`, which applies 002, 003, 004 and anything newer,
  then the BBL importer and the TP importer again. The second BBL and TP run
  is part of the normal sequence: BBL's chosen-or-random skill sources and
  the unspent SPP both importers store read batch 004's advancement costs,
  which exist only once the plain `apply` has run. The `deploy-local` and
  `deploy-production` skills run this whole sequence as their full import.
  A plain `apply` on a fresh database before the source importers fails at
  002, which references rows only the sources create, and leaves it
  unrecorded; it is safe to rerun after the sources.
- **Checking a scratch build:** the check that every batch applies from
  scratch is `deploy-local`'s full import on an empty database. It needs the
  gitignored BBL and TP downloads, so CI cannot run it. Run it after adding a
  batch that fills or repairs players, since a batch generated from production
  can depend on data production got from a source the scratch import lacks.
  The generator leaves out repairs of players the roster copies the TP import
  sends do not list, unless an earlier batch or the same run fills the player,
  or no downloaded file shows the player and every file was readable (see
  [Recording lasting reductions](recording-lasting-reductions.md)).
  This check covers what the generator cannot see.
- **Long-lived database (production):** a plain `apply`. It
  applies just the batches not yet recorded.

## Tested

`test/importer-double-run.e2e-spec.ts` runs `apply 001-initial-seed`, a BBL/TP
stand-in and a plain `apply`, twice against a real Postgres. Without the real
source importers batch 002 always fails on its references to rows only they
create, so the plain `apply` stops there and leaves it unrecorded; the batches
numbered above it are then run by directory so their content still takes part.
The suite asserts the second `apply 001-initial-seed` applies nothing,
`manual_import_batches` gains no row on the second run, and no other
`game_data` row changes. See also [re-running.md](re-running.md#tested).

# Batches

`tools/import-manual`'s curated data lives in numbered batches under
`tools/import-manual/data/batches/`. Each batch is applied to a database once
and then kept unchanged as a historical record; the database records which
batches it holds. A full import from scratch applies the first batch, runs
the BBL and TP importers, applies the rest in order, then runs the BBL and TP
importers again (see [Operating procedure](batch-commands.md#operating-procedure)).

## Layout

```text
tools/import-manual/data/batches/
  001-initial-seed/
  002-initial-cleanup/
  003-reset-curated-names/
  004-advancement-costs/
  005-tp-advancement-orders/
  006-bb2016-gutter-runner-skills/
  007-tp-low-spp-player-fills/
  008-tp-feed-player-fills/
  009-tp-feed-injured-player-fills/
  010-tp-journeyman-fills/
  011-tp-feed-disambiguated-fills/
  012-trophy-skill-grants/
  013-tp-lasting-injury-fills/
  014-tp-roster-snapshot-fills/
  015-rules-set-lasting-injuries/
  016-tp-feed-snapshot-fills/
  017-bb2025-squig-skills/
  018-bb2025-very-long-legs-tp-id/
  019-trophy-sort-order/
  020-tp-ended-competition-fills/
  021-curate-coach-names/
  022-tp-team-era-uuids/
  023-era-end-dates/
  024-minor-season-25-end-date/
  025-season-mvp-nominations/
  026-season-leader-nominations/
  027-tp-season-healing-fills/
```

A batch directory is named `NNN-<slug>`: a three-digit number and a lowercase
hyphenated slug. The layout, the naming rule and the fill and repair schemas
live in [manual-batch](../manual-batch/index.md).

- Numbers order the batches and must be unique. A batch is applied after every
  lower-numbered one. Batch 002 references rows only the BBL and TP importers
  create, so it can only be applied after them; a batch numbered above it
  therefore also lands after them on a scratch import. If such a batch
  supplies curation a source importer needs, that importer leaves the
  affected result out on its first run: a TP keyword or skill it reports as
  missing, or, without a report, BBL's chosen-or-random source of a gained
  skill and the unspent SPP both importers store, which read batch 004's
  advancement costs. A scratch import therefore runs the BBL and TP importers
  again after `apply`. They are idempotent upserts, so the second run fills in
  what the first left out. Batch 004 cannot be sequenced before the sources
  instead, because it also references rows they and batch 002 create.
  `apply <batch>` applies exactly one batch, provided every lower-numbered
  batch is recorded or applied first.
- Within a batch, every `.json5` file directly in the directory is read in
  alphabetical order and pooled exactly as described in
  [Data file format](data-file-format.md).

## The batches

[Batch history](batch-history.md) describes what each batch holds, why it
exists and when it applies.

## Changing curated data

Never edit an applied batch — not even to fix a typo. Put the change in a new
batch with the next free number, restating only what changes; an entry
overlays the existing row (see [Data file format](data-file-format.md)). An entry that
restates a race, star player or keyword should carry exactly the external ids
the earlier entry has: the review tools match a later batch's entry to an
earlier one by their full set of external ids. The importer refuses to run when
an applied batch's content no longer matches what was recorded, and when a
recorded batch has been renamed or removed.

Two exceptions have been made. Batch 009 (see
[its entry](batch-history.md#009-tp-feed-injured-player-fills)) was extended so a
scratch import can apply it. Batch 001 was extended once to carry the league,
era and rules-set catalog: the leagues' `Name` ids, each era's rules sets, and
the rules sets in their own file.
Production already held exactly that data, so only its ledger hash changed. A
batch that a scratch import cannot apply may be extended so it carries the
data production already holds, when no later batch can do it (a fill must run
before the same batch's repairs). In every such case production's recorded
hash is updated once by hand, with an update that matches the batch's name and
old hash, the new hash computed by `BatchContentHashService`:

```sql
UPDATE game_data.manual_import_batches
SET content_hash = '<new hash>'
WHERE name = '<batch name>' AND content_hash = '<old hash>';
```

The update must land before the next `apply` against that database, or the
run fails on the changed batch.

Editing comments or formatting in an applied batch is harmless: the recorded
content hash is computed over the parsed content (SHA-256 of its canonical
JSON, object keys sorted, empty sections dropped, schema defaults left out),
so only a change to a value or to the order of entries changes it.

## Tracking

The `game_data.manual_import_batches` table records each applied batch's
name, content hash and when it was applied. The tool reads and writes it only
through the API (`manualImportBatches.list` / `.record`; see
[RPC conventions](../api/rpc-conventions.md)), never the database directly.
A database restored from a backup brings its ledger with it; a dropped and
recreated database starts with an empty one.

## Applying batches

[Applying batches](batch-commands.md) lists the commands, the operating
procedure for scratch and long-lived databases, and the test that covers them.

-- "Beefcake Bullies" and "BEEFCAKE BULLIES" are one team: the TP import
-- created the all-caps row because neither its TP ids nor its exact name
-- matched the existing one. Merge the duplicate into the survivor: its team
-- eras (and so everything hung off them) and its team-level external IDs
-- move to the survivor, then the leftover row is deleted. The external IDs
-- are read here, not listed, so an ID an import added before this runs moves
-- too, and the importer keeps resolving the all-caps name and its TP ids to
-- the survivor afterwards.
--
-- Deleting the leftover row, with its history, is a one-time exception to
-- tracked rows never being deleted (see docs/database.md). The versioning
-- trigger is disabled only around that delete and re-enabled in the same
-- transaction. Deleting it cannot orphan anything: only team_eras and
-- teams_external_ids reference teams, and both have been moved; a
-- foreign-key error here means a reference was missed and rolls back.
--
-- A guard that fails skips the merge with a warning instead of raising,
-- because a migration that raises stops the app from starting. Databases
-- without both teams (fresh or local ones) skip silently. Different coaches
-- or races mean the rows may not be one team, and because an import
-- overwrites both values, a merged row could flip between them.
DO $$
DECLARE
  survivor_id integer;
  duplicate_id integer;
BEGIN
  -- A still-running app can import while a deploy migrates. Block writes to
  -- every table read and moved here until this transaction ends, so nothing
  -- checked below changes before the delete. The mode is the one disabling
  -- the trigger needs anyway, so no later lock upgrade can deadlock.
  LOCK TABLE
    "game_data"."teams",
    "game_data"."team_eras",
    "game_data"."teams_external_ids"
  IN SHARE ROW EXCLUSIVE MODE;

  IF (SELECT count(*) FROM "game_data"."teams" WHERE "name" = 'Beefcake Bullies') > 1
    OR (SELECT count(*) FROM "game_data"."teams" WHERE "name" = 'BEEFCAKE BULLIES') > 1
  THEN
    RAISE WARNING 'Skipping the Beefcake Bullies merge: a team name matches more than one row.';
    RETURN;
  END IF;

  SELECT "id" INTO survivor_id FROM "game_data"."teams" WHERE "name" = 'Beefcake Bullies';
  SELECT "id" INTO duplicate_id FROM "game_data"."teams" WHERE "name" = 'BEEFCAKE BULLIES';
  IF survivor_id IS NULL OR duplicate_id IS NULL THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "game_data"."teams" AS d
    JOIN "game_data"."teams" AS s ON s."id" = survivor_id
    WHERE d."id" = duplicate_id
      AND (d."coach_id" <> s."coach_id" OR d."race_id" <> s."race_id")
  ) THEN
    RAISE WARNING 'Skipping the Beefcake Bullies merge: the teams have different coaches or races.';
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "game_data"."team_eras" AS d
    JOIN "game_data"."team_eras" AS s ON s."era_id" = d."era_id"
    WHERE d."team_id" = duplicate_id
      AND s."team_id" = survivor_id
  ) THEN
    RAISE WARNING 'Skipping the Beefcake Bullies merge: both teams have a team era in the same era.';
    RETURN;
  END IF;

  UPDATE "game_data"."team_eras"
  SET "team_id" = survivor_id
  WHERE "team_id" = duplicate_id;

  UPDATE "game_data"."teams_external_ids"
  SET "team_id" = survivor_id
  WHERE "team_id" = duplicate_id;

  ALTER TABLE "game_data"."teams" DISABLE TRIGGER teams_versioning;
  DELETE FROM "game_data"."teams_history" WHERE "id" = duplicate_id;
  DELETE FROM "game_data"."teams" WHERE "id" = duplicate_id;
  -- The delete queues a deferred check of the history foreign key on teams,
  -- and a table with pending trigger events cannot be altered: fire it now.
  -- Only that one constraint is touched, and it is deferred again afterwards,
  -- because the setting would otherwise last for the rest of the migration
  -- transaction and break the deferred history checks of later migrations.
  SET CONSTRAINTS "game_data"."teams_history_id_teams_id_fkey" IMMEDIATE;
  ALTER TABLE "game_data"."teams" ENABLE TRIGGER teams_versioning;
  SET CONSTRAINTS "game_data"."teams_history_id_teams_id_fkey" DEFERRED;
END
$$;

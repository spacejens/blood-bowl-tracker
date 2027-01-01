-- Importers look a team up by its name in lower case, and external IDs are
-- matched by exact string, so a team stored only under "Da Boyz" would not be
-- found by name. Each team Name external ID therefore gains its lower-case
-- form as an extra Name external ID on the same team. Existing IDs stay as
-- they are, and no team's own name changes.
--
-- A team holding several casings of one name gets one lower-case ID. Nothing
-- is added when that ID already exists, so a second run changes nothing. When
-- different teams hold Name IDs that differ only by case, none of them gets
-- the ID, because nothing here can tell which team it means. That only warns,
-- since a migration that raises stops the app from starting.
--
-- The built-in "pg_c_utf8" collation lower-cases letters such as Å, Ä and Ö
-- whatever locale the database was created with. A plain INSERT, never
-- ON CONFLICT: see "History tracking" in docs/database.md.
DO $$
DECLARE
  name_system_id integer;
  collision record;
BEGIN
  -- A still-running app can import while a deploy migrates. Block writes until
  -- this transaction ends, so no ID added in between can violate the unique
  -- key on (external_system_id, external_id).
  LOCK TABLE "game_data"."teams_external_ids" IN SHARE ROW EXCLUSIVE MODE;

  SELECT "id" INTO name_system_id
  FROM "game_data"."external_systems"
  WHERE "name" = 'Name';
  IF name_system_id IS NULL THEN
    RETURN;
  END IF;

  FOR collision IN
    SELECT
      lower("external_id" COLLATE "pg_c_utf8") AS lowered,
      string_agg(DISTINCT "team_id"::text, ', ') AS team_ids
    FROM "game_data"."teams_external_ids"
    WHERE "external_system_id" = name_system_id
    GROUP BY 1
    HAVING count(DISTINCT "team_id") > 1
  LOOP
    RAISE WARNING 'Not adding the lower-case Name id "%": teams % hold Name ids that differ only by case.',
      collision.lowered, collision.team_ids;
  END LOOP;

  INSERT INTO "game_data"."teams_external_ids"
    ("team_id", "external_system_id", "external_id")
  SELECT
    min("team_id"),
    name_system_id,
    lower("external_id" COLLATE "pg_c_utf8")
  FROM "game_data"."teams_external_ids"
  WHERE "external_system_id" = name_system_id
  GROUP BY 3
  HAVING count(DISTINCT "team_id") = 1
    AND bool_and("external_id" <> lower("external_id" COLLATE "pg_c_utf8"));
END
$$;

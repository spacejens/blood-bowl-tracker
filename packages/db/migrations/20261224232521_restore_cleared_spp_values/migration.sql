-- Some BBL events have an acting player but lost their stored SPP value, when a
-- re-import could not resolve that player. Fill the value again, from the same
-- award table and by the same rule as SppAwardValuesService.resolveSppValue:
-- the award for the event's action type under the rules sets of the acting
-- player's era, where a row for the team's race wins over the baseline.
--
-- Only events with a BBL external id and no TP one are touched: the SPP of a
-- TP event is TP's own figure. An event whose action earns no SPP has no award row and
-- stays null. Databases without such events are left unchanged.
UPDATE "game_data"."match_events" AS me
SET "spp_value" = award."spp_value"
FROM (
  SELECT DISTINCT ON (e."id") e."id" AS "match_event_id", sav."spp_value"
  FROM "game_data"."match_events" AS e
  JOIN "game_data"."players" AS p ON p."id" = e."acting_player_id"
  JOIN "game_data"."team_eras" AS te ON te."id" = p."team_era_id"
  JOIN "game_data"."teams" AS t ON t."id" = te."team_id"
  JOIN "game_data"."era_rules_sets" AS ers ON ers."era_id" = te."era_id"
  JOIN "game_data"."spp_award_values" AS sav
    ON sav."rules_set_id" = ers."rules_set_id"
    AND sav."action_type" = e."action_type"
    AND (sav."race_id" IS NULL OR sav."race_id" = t."race_id")
  WHERE e."spp_value" IS NULL
    AND EXISTS (
      SELECT 1
      FROM "game_data"."match_events_external_ids" AS mei
      JOIN "game_data"."external_systems" AS es ON es."id" = mei."external_system_id"
      WHERE mei."match_event_id" = e."id"
        AND es."name" = 'tloeg.bbleague.se'
    )
    AND NOT EXISTS (
      SELECT 1
      FROM "game_data"."match_events_external_ids" AS mei
      JOIN "game_data"."external_systems" AS es ON es."id" = mei."external_system_id"
      WHERE mei."match_event_id" = e."id"
        AND es."name" = 'tourplay.net'
    )
  ORDER BY e."id", sav."race_id" NULLS LAST
) AS award
WHERE me."id" = award."match_event_id"
  AND me."spp_value" IS NULL;

-- sort_order is NOT NULL, but its starting value depends on recipient_kind,
-- which a column default cannot read. So the column is added nullable,
-- existing trophies are seeded (team 1000, player 2000, the same values
-- TrophiesService gives a new trophy without one, which keeps team trophies
-- before player trophies until curated values are applied), and only then
-- made NOT NULL. The history companion stays nullable: older history rows
-- predate the column. The versioning trigger is disabled for the seed so the
-- backfill records no history row of its own.
ALTER TABLE "game_data"."trophies" ADD COLUMN "sort_order" integer;--> statement-breakpoint
ALTER TABLE "game_data"."trophies_history" ADD COLUMN "sort_order" integer;--> statement-breakpoint
ALTER TABLE "game_data"."trophies" DISABLE TRIGGER trophies_versioning;--> statement-breakpoint
UPDATE "game_data"."trophies" SET "sort_order" = CASE "recipient_kind" WHEN 'team' THEN 1000 ELSE 2000 END;--> statement-breakpoint
ALTER TABLE "game_data"."trophies" ENABLE TRIGGER trophies_versioning;--> statement-breakpoint
ALTER TABLE "game_data"."trophies" ALTER COLUMN "sort_order" SET NOT NULL;

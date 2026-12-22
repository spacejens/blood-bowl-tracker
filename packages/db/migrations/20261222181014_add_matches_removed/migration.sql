ALTER TABLE "game_data"."matches" ADD COLUMN "removed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "game_data"."matches_history" ADD COLUMN "removed" boolean;--> statement-breakpoint
ALTER TABLE "game_data"."matches" ADD CONSTRAINT "matches_removed_only_when_unplayed" CHECK ("removed" = false OR "played_at" IS NULL);
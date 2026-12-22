ALTER TABLE "game_data"."matches" ADD COLUMN "scheduled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "game_data"."matches_history" ADD COLUMN "scheduled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "game_data"."matches" ALTER COLUMN "played_at" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "game_data"."matches_history" ALTER COLUMN "played_at" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "game_data"."matches" ADD CONSTRAINT "matches_scheduled_only_when_unplayed" CHECK ("scheduled_at" IS NULL OR "played_at" IS NULL);
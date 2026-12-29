ALTER TABLE "game_data"."competition_nominations" ADD COLUMN "open_announced_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "game_data"."competition_nominations" ADD COLUMN "grace_announced_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "game_data"."competition_nominations_history" ADD COLUMN "open_announced_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "game_data"."competition_nominations_history" ADD COLUMN "grace_announced_at" timestamp with time zone;
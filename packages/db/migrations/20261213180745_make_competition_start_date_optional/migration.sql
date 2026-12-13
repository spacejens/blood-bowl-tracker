ALTER TABLE "game_data"."competitions" ALTER COLUMN "start_date" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "game_data"."competitions_history" ALTER COLUMN "start_date" DROP NOT NULL;
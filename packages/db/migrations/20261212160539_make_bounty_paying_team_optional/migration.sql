ALTER TABLE "game_data"."bounties" ALTER COLUMN "paying_team_era_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "game_data"."bounties_history" ALTER COLUMN "paying_team_era_id" DROP NOT NULL;
ALTER TABLE "game_data"."matches" ADD COLUMN "awaits_bot_nominations" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "game_data"."matches_history" ADD COLUMN "awaits_bot_nominations" boolean;--> statement-breakpoint
CREATE UNIQUE INDEX "nominations_bot_match_player_unique" ON "game_data"."nominations" ("match_id","player_id") WHERE "by_bot";
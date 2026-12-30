ALTER TABLE "game_data"."competition_nominations" ADD COLUMN "leaders_nominated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "game_data"."competition_nominations_history" ADD COLUMN "leaders_nominated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "game_data"."trophies" ADD COLUMN "nominates_season_leaders" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "game_data"."trophies_history" ADD COLUMN "nominates_season_leaders" boolean;--> statement-breakpoint
ALTER TABLE "game_data"."trophies" ADD CONSTRAINT "trophies_nominates_season_leaders" CHECK (NOT "nominates_season_leaders" OR "award_rule_kind" IN ('max_count', 'max_spp_sum'));
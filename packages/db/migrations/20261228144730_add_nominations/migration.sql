CREATE TABLE "game_data"."nominations" (
	"id" serial PRIMARY KEY,
	"competition_id" integer NOT NULL,
	"player_id" integer NOT NULL,
	"match_id" integer,
	"reason" text NOT NULL,
	"nominator_discord_user_id" varchar(32) NOT NULL,
	"by_bot" boolean NOT NULL,
	"channel_message_id" varchar(32),
	"removed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"history_version" integer DEFAULT 1 NOT NULL,
	"history_period" tstzrange DEFAULT tstzrange(now(), null) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "game_data"."nominations_history" (LIKE "game_data"."nominations");
--> statement-breakpoint
ALTER TABLE "game_data"."nominations" ADD CONSTRAINT "nominations_competition_id_competitions_id_fkey" FOREIGN KEY ("competition_id") REFERENCES "game_data"."competitions"("id");--> statement-breakpoint
ALTER TABLE "game_data"."nominations" ADD CONSTRAINT "nominations_player_id_players_id_fkey" FOREIGN KEY ("player_id") REFERENCES "game_data"."players"("id");--> statement-breakpoint
ALTER TABLE "game_data"."nominations" ADD CONSTRAINT "nominations_match_id_matches_id_fkey" FOREIGN KEY ("match_id") REFERENCES "game_data"."matches"("id");
--> statement-breakpoint
ALTER TABLE "game_data"."nominations_history" ADD CONSTRAINT "nominations_history_pkey" PRIMARY KEY ("id", "history_version");
--> statement-breakpoint
ALTER TABLE "game_data"."nominations_history" ADD CONSTRAINT "nominations_history_id_fkey" FOREIGN KEY ("id") REFERENCES "game_data"."nominations"("id") DEFERRABLE INITIALLY DEFERRED;
--> statement-breakpoint
DROP TRIGGER IF EXISTS nominations_versioning ON "game_data"."nominations";
--> statement-breakpoint
CREATE TRIGGER nominations_versioning
  BEFORE INSERT OR UPDATE OR DELETE ON "game_data"."nominations"
  FOR EACH ROW EXECUTE PROCEDURE versioning(
    'history_period', 'game_data.nominations_history',
    true, true, true, false, true, 'history_version'
  );
--> statement-breakpoint
DROP TRIGGER IF EXISTS nominations_set_updated_at ON "game_data"."nominations";
--> statement-breakpoint
CREATE TRIGGER nominations_set_updated_at
  BEFORE UPDATE ON "game_data"."nominations"
  FOR EACH ROW EXECUTE PROCEDURE set_updated_at();

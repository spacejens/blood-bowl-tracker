CREATE TYPE "game_data"."bounty_outcome" AS ENUM('active', 'claimed', 'escaped_retired', 'escaped_era_ended');--> statement-breakpoint
CREATE TABLE "game_data"."bounties" (
	"id" serial PRIMARY KEY,
	"player_id" integer NOT NULL,
	"paying_team_era_id" integer NOT NULL,
	"amount" integer NOT NULL,
	"reason" text NOT NULL,
	"outcome" "game_data"."bounty_outcome" DEFAULT 'active'::"game_data"."bounty_outcome" NOT NULL,
	"settled_at" timestamp with time zone,
	"claiming_team_era_id" integer,
	"claiming_player_id" integer,
	"claiming_match_id" integer,
	"announcement_message_id" varchar(32),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"history_version" integer DEFAULT 1 NOT NULL,
	"history_period" tstzrange DEFAULT tstzrange(now(), null) NOT NULL,
	CONSTRAINT "bounties_amount_positive" CHECK ("amount" > 0),
	CONSTRAINT "bounties_settled_at_iff_settled" CHECK (("outcome" = 'active' AND "settled_at" IS NULL) OR ("outcome" <> 'active' AND "settled_at" IS NOT NULL)),
	CONSTRAINT "bounties_claiming_only_when_claimed" CHECK ("outcome" = 'claimed' OR ("claiming_team_era_id" IS NULL AND "claiming_player_id" IS NULL AND "claiming_match_id" IS NULL)),
	CONSTRAINT "bounties_claimed_has_team" CHECK ("outcome" <> 'claimed' OR "claiming_team_era_id" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "game_data"."bounties_history" (LIKE "game_data"."bounties");
--> statement-breakpoint
CREATE TABLE "game_data"."bounties_external_ids" (
	"id" serial PRIMARY KEY,
	"bounty_id" integer NOT NULL,
	"external_system_id" integer NOT NULL,
	"external_id" varchar(255) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"history_version" integer DEFAULT 1 NOT NULL,
	"history_period" tstzrange DEFAULT tstzrange(now(), null) NOT NULL,
	CONSTRAINT "bounties_external_ids_external_system_id_external_id_unique" UNIQUE("external_system_id","external_id")
);
--> statement-breakpoint
CREATE TABLE "game_data"."bounties_external_ids_history" (LIKE "game_data"."bounties_external_ids");
--> statement-breakpoint
ALTER TABLE "game_data"."bounties" ADD CONSTRAINT "bounties_player_id_players_id_fkey" FOREIGN KEY ("player_id") REFERENCES "game_data"."players"("id");--> statement-breakpoint
ALTER TABLE "game_data"."bounties" ADD CONSTRAINT "bounties_paying_team_era_id_team_eras_id_fkey" FOREIGN KEY ("paying_team_era_id") REFERENCES "game_data"."team_eras"("id");--> statement-breakpoint
ALTER TABLE "game_data"."bounties" ADD CONSTRAINT "bounties_claiming_team_era_id_team_eras_id_fkey" FOREIGN KEY ("claiming_team_era_id") REFERENCES "game_data"."team_eras"("id");--> statement-breakpoint
ALTER TABLE "game_data"."bounties" ADD CONSTRAINT "bounties_claiming_player_id_players_id_fkey" FOREIGN KEY ("claiming_player_id") REFERENCES "game_data"."players"("id");--> statement-breakpoint
ALTER TABLE "game_data"."bounties" ADD CONSTRAINT "bounties_claiming_match_id_matches_id_fkey" FOREIGN KEY ("claiming_match_id") REFERENCES "game_data"."matches"("id");--> statement-breakpoint
ALTER TABLE "game_data"."bounties_external_ids" ADD CONSTRAINT "bounties_external_ids_bounty_id_bounties_id_fkey" FOREIGN KEY ("bounty_id") REFERENCES "game_data"."bounties"("id");--> statement-breakpoint
ALTER TABLE "game_data"."bounties_external_ids" ADD CONSTRAINT "bounties_external_ids_gKLqZrJnQ12X_fkey" FOREIGN KEY ("external_system_id") REFERENCES "game_data"."external_systems"("id");
--> statement-breakpoint
ALTER TABLE "game_data"."bounties_history" ADD CONSTRAINT "bounties_history_pkey" PRIMARY KEY ("id", "history_version");
--> statement-breakpoint
ALTER TABLE "game_data"."bounties_history" ADD CONSTRAINT "bounties_history_id_fkey" FOREIGN KEY ("id") REFERENCES "game_data"."bounties"("id") DEFERRABLE INITIALLY DEFERRED;
--> statement-breakpoint
DROP TRIGGER IF EXISTS bounties_versioning ON "game_data"."bounties";
--> statement-breakpoint
CREATE TRIGGER bounties_versioning
  BEFORE INSERT OR UPDATE OR DELETE ON "game_data"."bounties"
  FOR EACH ROW EXECUTE PROCEDURE versioning(
    'history_period', 'game_data.bounties_history',
    true, true, true, false, true, 'history_version'
  );
--> statement-breakpoint
DROP TRIGGER IF EXISTS bounties_set_updated_at ON "game_data"."bounties";
--> statement-breakpoint
CREATE TRIGGER bounties_set_updated_at
  BEFORE UPDATE ON "game_data"."bounties"
  FOR EACH ROW EXECUTE PROCEDURE set_updated_at();
--> statement-breakpoint
ALTER TABLE "game_data"."bounties_external_ids_history" ADD CONSTRAINT "bounties_external_ids_history_pkey" PRIMARY KEY ("id", "history_version");
--> statement-breakpoint
ALTER TABLE "game_data"."bounties_external_ids_history" ADD CONSTRAINT "bounties_external_ids_history_id_fkey" FOREIGN KEY ("id") REFERENCES "game_data"."bounties_external_ids"("id") DEFERRABLE INITIALLY DEFERRED;
--> statement-breakpoint
DROP TRIGGER IF EXISTS bounties_external_ids_versioning ON "game_data"."bounties_external_ids";
--> statement-breakpoint
CREATE TRIGGER bounties_external_ids_versioning
  BEFORE INSERT OR UPDATE OR DELETE ON "game_data"."bounties_external_ids"
  FOR EACH ROW EXECUTE PROCEDURE versioning(
    'history_period', 'game_data.bounties_external_ids_history',
    true, true, true, false, true, 'history_version'
  );
--> statement-breakpoint
DROP TRIGGER IF EXISTS bounties_external_ids_set_updated_at ON "game_data"."bounties_external_ids";
--> statement-breakpoint
CREATE TRIGGER bounties_external_ids_set_updated_at
  BEFORE UPDATE ON "game_data"."bounties_external_ids"
  FOR EACH ROW EXECUTE PROCEDURE set_updated_at();

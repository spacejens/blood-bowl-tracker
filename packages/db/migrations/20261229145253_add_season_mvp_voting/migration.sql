CREATE TYPE "game_data"."nomination_vote_round" AS ENUM('voting', 'revote');--> statement-breakpoint
ALTER TYPE "game_data"."nomination_stage" ADD VALUE 'unawarded';--> statement-breakpoint
CREATE TABLE "game_data"."nomination_ballot_messages" (
	"id" serial PRIMARY KEY,
	"competition_id" integer NOT NULL,
	"round" "game_data"."nomination_vote_round" NOT NULL,
	"position" integer NOT NULL,
	"discord_message_id" varchar(32) NOT NULL,
	"content_hash" varchar(64) NOT NULL,
	"closed_at" timestamp with time zone,
	"removed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"history_version" integer DEFAULT 1 NOT NULL,
	"history_period" tstzrange DEFAULT tstzrange(now(), null) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "game_data"."nomination_ballot_messages_history" (LIKE "game_data"."nomination_ballot_messages");
--> statement-breakpoint
CREATE TABLE "game_data"."nomination_votes" (
	"id" serial PRIMARY KEY,
	"competition_id" integer NOT NULL,
	"round" "game_data"."nomination_vote_round" NOT NULL,
	"voter_discord_user_id" varchar(32) NOT NULL,
	"player_id" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"history_version" integer DEFAULT 1 NOT NULL,
	"history_period" tstzrange DEFAULT tstzrange(now(), null) NOT NULL,
	CONSTRAINT "nomination_votes_competition_round_voter_unique" UNIQUE("competition_id","round","voter_discord_user_id")
);
--> statement-breakpoint
CREATE TABLE "game_data"."nomination_votes_history" (LIKE "game_data"."nomination_votes");
--> statement-breakpoint
ALTER TABLE "game_data"."competition_nominations" ADD COLUMN "voting_ends_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "game_data"."competition_nominations" ADD COLUMN "revote_ends_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "game_data"."competition_nominations" ADD COLUMN "revote_candidate_player_ids" jsonb;--> statement-breakpoint
ALTER TABLE "game_data"."competition_nominations" ADD COLUMN "result_announced_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "game_data"."competition_nominations_history" ADD COLUMN "voting_ends_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "game_data"."competition_nominations_history" ADD COLUMN "revote_ends_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "game_data"."competition_nominations_history" ADD COLUMN "revote_candidate_player_ids" jsonb;--> statement-breakpoint
ALTER TABLE "game_data"."competition_nominations_history" ADD COLUMN "result_announced_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "nomination_ballot_messages_standing_unique" ON "game_data"."nomination_ballot_messages" ("competition_id","round","position") WHERE "removed_at" IS NULL;--> statement-breakpoint
ALTER TABLE "game_data"."nomination_ballot_messages" ADD CONSTRAINT "nomination_ballot_messages_competition_id_competitions_id_fkey" FOREIGN KEY ("competition_id") REFERENCES "game_data"."competitions"("id");--> statement-breakpoint
ALTER TABLE "game_data"."nomination_votes" ADD CONSTRAINT "nomination_votes_competition_id_competitions_id_fkey" FOREIGN KEY ("competition_id") REFERENCES "game_data"."competitions"("id");--> statement-breakpoint
ALTER TABLE "game_data"."nomination_votes" ADD CONSTRAINT "nomination_votes_player_id_players_id_fkey" FOREIGN KEY ("player_id") REFERENCES "game_data"."players"("id");
--> statement-breakpoint
ALTER TABLE "game_data"."nomination_ballot_messages_history" ADD CONSTRAINT "nomination_ballot_messages_history_pkey" PRIMARY KEY ("id", "history_version");
--> statement-breakpoint
ALTER TABLE "game_data"."nomination_ballot_messages_history" ADD CONSTRAINT "nomination_ballot_messages_history_id_fkey" FOREIGN KEY ("id") REFERENCES "game_data"."nomination_ballot_messages"("id") DEFERRABLE INITIALLY DEFERRED;
--> statement-breakpoint
DROP TRIGGER IF EXISTS nomination_ballot_messages_versioning ON "game_data"."nomination_ballot_messages";
--> statement-breakpoint
CREATE TRIGGER nomination_ballot_messages_versioning
  BEFORE INSERT OR UPDATE OR DELETE ON "game_data"."nomination_ballot_messages"
  FOR EACH ROW EXECUTE PROCEDURE versioning(
    'history_period', 'game_data.nomination_ballot_messages_history',
    true, true, true, false, true, 'history_version'
  );
--> statement-breakpoint
DROP TRIGGER IF EXISTS nomination_ballot_messages_set_updated_at ON "game_data"."nomination_ballot_messages";
--> statement-breakpoint
CREATE TRIGGER nomination_ballot_messages_set_updated_at
  BEFORE UPDATE ON "game_data"."nomination_ballot_messages"
  FOR EACH ROW EXECUTE PROCEDURE set_updated_at();
--> statement-breakpoint
ALTER TABLE "game_data"."nomination_votes_history" ADD CONSTRAINT "nomination_votes_history_pkey" PRIMARY KEY ("id", "history_version");
--> statement-breakpoint
ALTER TABLE "game_data"."nomination_votes_history" ADD CONSTRAINT "nomination_votes_history_id_fkey" FOREIGN KEY ("id") REFERENCES "game_data"."nomination_votes"("id") DEFERRABLE INITIALLY DEFERRED;
--> statement-breakpoint
DROP TRIGGER IF EXISTS nomination_votes_versioning ON "game_data"."nomination_votes";
--> statement-breakpoint
CREATE TRIGGER nomination_votes_versioning
  BEFORE INSERT OR UPDATE OR DELETE ON "game_data"."nomination_votes"
  FOR EACH ROW EXECUTE PROCEDURE versioning(
    'history_period', 'game_data.nomination_votes_history',
    true, true, true, false, true, 'history_version'
  );
--> statement-breakpoint
DROP TRIGGER IF EXISTS nomination_votes_set_updated_at ON "game_data"."nomination_votes";
--> statement-breakpoint
CREATE TRIGGER nomination_votes_set_updated_at
  BEFORE UPDATE ON "game_data"."nomination_votes"
  FOR EACH ROW EXECUTE PROCEDURE set_updated_at();

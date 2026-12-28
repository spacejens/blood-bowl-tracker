CREATE TYPE "game_data"."nomination_stage" AS ENUM('open', 'grace', 'voting', 'revote', 'awarded');--> statement-breakpoint
CREATE TABLE "game_data"."competition_nominations" (
	"id" serial PRIMARY KEY,
	"competition_id" integer NOT NULL CONSTRAINT "competition_nominations_competition_id_unique" UNIQUE,
	"stage" "game_data"."nomination_stage" NOT NULL,
	"grace_ends_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"history_version" integer DEFAULT 1 NOT NULL,
	"history_period" tstzrange DEFAULT tstzrange(now(), null) NOT NULL,
	CONSTRAINT "competition_nominations_grace_ends_at_after_open" CHECK (("stage" = 'open') = ("grace_ends_at" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "game_data"."competition_nominations_history" (LIKE "game_data"."competition_nominations");
--> statement-breakpoint
ALTER TABLE "game_data"."competition_nominations" ADD CONSTRAINT "competition_nominations_competition_id_competitions_id_fkey" FOREIGN KEY ("competition_id") REFERENCES "game_data"."competitions"("id");
--> statement-breakpoint
ALTER TABLE "game_data"."competition_nominations_history" ADD CONSTRAINT "competition_nominations_history_pkey" PRIMARY KEY ("id", "history_version");
--> statement-breakpoint
ALTER TABLE "game_data"."competition_nominations_history" ADD CONSTRAINT "competition_nominations_history_id_fkey" FOREIGN KEY ("id") REFERENCES "game_data"."competition_nominations"("id") DEFERRABLE INITIALLY DEFERRED;
--> statement-breakpoint
DROP TRIGGER IF EXISTS competition_nominations_versioning ON "game_data"."competition_nominations";
--> statement-breakpoint
CREATE TRIGGER competition_nominations_versioning
  BEFORE INSERT OR UPDATE OR DELETE ON "game_data"."competition_nominations"
  FOR EACH ROW EXECUTE PROCEDURE versioning(
    'history_period', 'game_data.competition_nominations_history',
    true, true, true, false, true, 'history_version'
  );
--> statement-breakpoint
DROP TRIGGER IF EXISTS competition_nominations_set_updated_at ON "game_data"."competition_nominations";
--> statement-breakpoint
CREATE TRIGGER competition_nominations_set_updated_at
  BEFORE UPDATE ON "game_data"."competition_nominations"
  FOR EACH ROW EXECUTE PROCEDURE set_updated_at();

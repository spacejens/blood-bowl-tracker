CREATE TYPE "game_data"."game_event_origin" AS ENUM('bbl-import', 'tp-import', 'manual-import', 'tp-live', 'bot', 'clock');--> statement-breakpoint
CREATE TYPE "game_data"."game_event_type" AS ENUM('player_status_changed', 'player_killed', 'era_ended');--> statement-breakpoint
CREATE TABLE "game_data"."era_end_events" (
	"id" serial PRIMARY KEY,
	"era_id" integer NOT NULL UNIQUE,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"history_version" integer DEFAULT 1 NOT NULL,
	"history_period" tstzrange DEFAULT tstzrange(now(), null) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "game_data"."era_end_events_history" (LIKE "game_data"."era_end_events");
--> statement-breakpoint
CREATE TABLE "game_data"."game_event_cursors" (
	"id" serial PRIMARY KEY,
	"subscriber" varchar(64) NOT NULL UNIQUE,
	"last_tx_id" xid8 NOT NULL,
	"last_event_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "game_data"."game_events" (
	"id" serial PRIMARY KEY,
	"type" "game_data"."game_event_type" NOT NULL,
	"origin" "game_data"."game_event_origin" NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"schema_version" integer NOT NULL,
	"payload" jsonb NOT NULL,
	"poison_reported_at" timestamp with time zone,
	"tx_id" xid8 DEFAULT pg_current_xact_id() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "game_events_tx_id_id_index" ON "game_data"."game_events" ("tx_id","id");--> statement-breakpoint
ALTER TABLE "game_data"."era_end_events" ADD CONSTRAINT "era_end_events_era_id_eras_id_fkey" FOREIGN KEY ("era_id") REFERENCES "game_data"."eras"("id");
--> statement-breakpoint
ALTER TABLE "game_data"."era_end_events_history" ADD CONSTRAINT "era_end_events_history_pkey" PRIMARY KEY ("id", "history_version");
--> statement-breakpoint
ALTER TABLE "game_data"."era_end_events_history" ADD CONSTRAINT "era_end_events_history_id_fkey" FOREIGN KEY ("id") REFERENCES "game_data"."era_end_events"("id") DEFERRABLE INITIALLY DEFERRED;
--> statement-breakpoint
DROP TRIGGER IF EXISTS era_end_events_versioning ON "game_data"."era_end_events";
--> statement-breakpoint
CREATE TRIGGER era_end_events_versioning
  BEFORE INSERT OR UPDATE OR DELETE ON "game_data"."era_end_events"
  FOR EACH ROW EXECUTE PROCEDURE versioning(
    'history_period', 'game_data.era_end_events_history',
    true, true, true, false, true, 'history_version'
  );
--> statement-breakpoint
DROP TRIGGER IF EXISTS era_end_events_set_updated_at ON "game_data"."era_end_events";
--> statement-breakpoint
CREATE TRIGGER era_end_events_set_updated_at
  BEFORE UPDATE ON "game_data"."era_end_events"
  FOR EACH ROW EXECUTE PROCEDURE set_updated_at();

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
	"last_event_id" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"history_version" integer DEFAULT 1 NOT NULL,
	"history_period" tstzrange DEFAULT tstzrange(now(), null) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "game_data"."game_event_cursors_history" (LIKE "game_data"."game_event_cursors");
--> statement-breakpoint
CREATE TABLE "game_data"."game_events" (
	"id" serial PRIMARY KEY,
	"type" "game_data"."game_event_type" NOT NULL,
	"origin" "game_data"."game_event_origin" NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"schema_version" integer NOT NULL,
	"payload" jsonb NOT NULL,
	"poison_reported_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"history_version" integer DEFAULT 1 NOT NULL,
	"history_period" tstzrange DEFAULT tstzrange(now(), null) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "game_data"."game_events_history" (LIKE "game_data"."game_events");
--> statement-breakpoint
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
--> statement-breakpoint
ALTER TABLE "game_data"."game_event_cursors_history" ADD CONSTRAINT "game_event_cursors_history_pkey" PRIMARY KEY ("id", "history_version");
--> statement-breakpoint
ALTER TABLE "game_data"."game_event_cursors_history" ADD CONSTRAINT "game_event_cursors_history_id_fkey" FOREIGN KEY ("id") REFERENCES "game_data"."game_event_cursors"("id") DEFERRABLE INITIALLY DEFERRED;
--> statement-breakpoint
DROP TRIGGER IF EXISTS game_event_cursors_versioning ON "game_data"."game_event_cursors";
--> statement-breakpoint
CREATE TRIGGER game_event_cursors_versioning
  BEFORE INSERT OR UPDATE OR DELETE ON "game_data"."game_event_cursors"
  FOR EACH ROW EXECUTE PROCEDURE versioning(
    'history_period', 'game_data.game_event_cursors_history',
    true, true, true, false, true, 'history_version'
  );
--> statement-breakpoint
DROP TRIGGER IF EXISTS game_event_cursors_set_updated_at ON "game_data"."game_event_cursors";
--> statement-breakpoint
CREATE TRIGGER game_event_cursors_set_updated_at
  BEFORE UPDATE ON "game_data"."game_event_cursors"
  FOR EACH ROW EXECUTE PROCEDURE set_updated_at();
--> statement-breakpoint
ALTER TABLE "game_data"."game_events_history" ADD CONSTRAINT "game_events_history_pkey" PRIMARY KEY ("id", "history_version");
--> statement-breakpoint
ALTER TABLE "game_data"."game_events_history" ADD CONSTRAINT "game_events_history_id_fkey" FOREIGN KEY ("id") REFERENCES "game_data"."game_events"("id") DEFERRABLE INITIALLY DEFERRED;
--> statement-breakpoint
DROP TRIGGER IF EXISTS game_events_versioning ON "game_data"."game_events";
--> statement-breakpoint
CREATE TRIGGER game_events_versioning
  BEFORE INSERT OR UPDATE OR DELETE ON "game_data"."game_events"
  FOR EACH ROW EXECUTE PROCEDURE versioning(
    'history_period', 'game_data.game_events_history',
    true, true, true, false, true, 'history_version'
  );
--> statement-breakpoint
DROP TRIGGER IF EXISTS game_events_set_updated_at ON "game_data"."game_events";
--> statement-breakpoint
CREATE TRIGGER game_events_set_updated_at
  BEFORE UPDATE ON "game_data"."game_events"
  FOR EACH ROW EXECUTE PROCEDURE set_updated_at();

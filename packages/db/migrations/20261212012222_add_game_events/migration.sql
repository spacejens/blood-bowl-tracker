CREATE SCHEMA "game_events";
--> statement-breakpoint
CREATE TYPE "game_events"."game_event_origin" AS ENUM('bbl-import', 'tp-import', 'manual-import', 'tp-live', 'bot', 'clock');--> statement-breakpoint
CREATE TYPE "game_events"."game_event_type" AS ENUM('player_status_changed', 'player_killed', 'era_ended');--> statement-breakpoint
CREATE TABLE "game_events"."game_event_cursors" (
	"id" serial PRIMARY KEY,
	"subscriber" varchar(64) NOT NULL UNIQUE,
	"last_tx_id" xid8 NOT NULL,
	"last_event_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "game_events"."game_events" (
	"id" serial PRIMARY KEY,
	"type" "game_events"."game_event_type" NOT NULL,
	"origin" "game_events"."game_event_origin" NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"schema_version" integer NOT NULL,
	"payload" jsonb NOT NULL,
	"poison_reported_at" timestamp with time zone,
	"tx_id" xid8 DEFAULT pg_current_xact_id() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "game_data"."eras" ADD COLUMN "end_event_published" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "game_data"."eras_history" ADD COLUMN "end_event_published" boolean;--> statement-breakpoint
CREATE INDEX "game_events_tx_id_id_index" ON "game_events"."game_events" ("tx_id","id");
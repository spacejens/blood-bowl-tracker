CREATE TYPE "game_events"."game_event_give_up_resolution" AS ENUM('retried', 'dismissed');--> statement-breakpoint
CREATE TABLE "game_events"."game_event_give_ups" (
	"id" serial PRIMARY KEY,
	"subscriber" varchar(64) NOT NULL,
	"event_id" integer NOT NULL,
	"attempts" integer NOT NULL,
	"last_error" text NOT NULL,
	"given_up_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"resolution" "game_events"."game_event_give_up_resolution",
	CONSTRAINT "game_event_give_ups_subscriber_event_id_unique" UNIQUE("subscriber","event_id"),
	CONSTRAINT "game_event_give_ups_resolved_together" CHECK (("resolved_at" IS NULL) = ("resolution" IS NULL))
);
--> statement-breakpoint
CREATE INDEX "game_event_give_ups_event_id_index" ON "game_events"."game_event_give_ups" ("event_id");--> statement-breakpoint
ALTER TABLE "game_events"."game_event_give_ups" ADD CONSTRAINT "game_event_give_ups_event_id_game_events_id_fkey" FOREIGN KEY ("event_id") REFERENCES "game_events"."game_events"("id") ON DELETE RESTRICT;
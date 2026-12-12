ALTER TYPE "game_data"."bounty_outcome" ADD VALUE 'killed' BEFORE 'escaped_retired';--> statement-breakpoint
ALTER TABLE "game_data"."bounties" ADD COLUMN "settlement_message_id" varchar(32);--> statement-breakpoint
ALTER TABLE "game_data"."bounties_history" ADD COLUMN "settlement_message_id" varchar(32);
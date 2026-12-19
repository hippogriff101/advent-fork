ALTER TABLE "missions" ADD COLUMN "slack_bot" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "bot_features" text;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "feature_check" jsonb;
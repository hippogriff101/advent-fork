ALTER TABLE "time_waivers" ADD COLUMN "skip_time" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "time_waivers" ADD COLUMN "late" boolean DEFAULT false NOT NULL;
CREATE TABLE "time_waivers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"day" integer NOT NULL,
	"reason" text NOT NULL,
	"granted_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "time_waivers_user_day" UNIQUE("user_id","day")
);
--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "time_waiver" text;--> statement-breakpoint
ALTER TABLE "time_waivers" ADD CONSTRAINT "time_waivers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_waivers" ADD CONSTRAINT "time_waivers_day_missions_day_fk" FOREIGN KEY ("day") REFERENCES "public"."missions"("day") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_waivers" ADD CONSTRAINT "time_waivers_granted_by_users_id_fk" FOREIGN KEY ("granted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
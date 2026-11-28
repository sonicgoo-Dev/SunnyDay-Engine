ALTER TABLE "ws"."lead_alert" ALTER COLUMN "contact_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "ws"."lead_alert" ADD COLUMN "what" text DEFAULT 'new' NOT NULL;--> statement-breakpoint
ALTER TABLE "ws"."lead_alert" ADD COLUMN "submission_id" uuid;--> statement-breakpoint
ALTER TABLE "ws"."lead_alert" ADD COLUMN "person_name" text;--> statement-breakpoint
ALTER TABLE "ws"."lead_alert" ADD CONSTRAINT "lead_alert_submission_id_form_submission_id_fk" FOREIGN KEY ("submission_id") REFERENCES "ws"."form_submission"("id") ON DELETE set null ON UPDATE no action;
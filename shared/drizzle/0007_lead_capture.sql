CREATE TABLE "ws"."form_submission" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"door" text NOT NULL,
	"entry_key" text NOT NULL,
	"form_name" text NOT NULL,
	"page_url" text,
	"answers" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"person_name" text,
	"person_email" text,
	"person_phone" text,
	"submitted_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"state" text DEFAULT 'waiting' NOT NULL,
	"contact_id" uuid
);
--> statement-breakpoint
CREATE TABLE "ws"."lead_alert" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"contact_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"line" text DEFAULT '' NOT NULL,
	"door" text NOT NULL,
	"source" text NOT NULL,
	"from_email" text,
	"unsure" boolean DEFAULT false NOT NULL,
	"state" text DEFAULT 'waiting' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"answered_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "ws"."lead_check" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"mail_message_id" uuid NOT NULL,
	"paused_why" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ws"."lead_lesson" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"address" text NOT NULL,
	"contact_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ws"."site_connection" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"sealed" text NOT NULL,
	"site_url" text,
	"made_at" timestamp with time zone DEFAULT now() NOT NULL,
	"made_by" text,
	"last_received_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "ws"."mail_message" ADD COLUMN "bulk" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "ws"."mail_message" ADD COLUMN "lead_seen" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "ws"."form_submission" ADD CONSTRAINT "form_submission_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "core"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ws"."form_submission" ADD CONSTRAINT "form_submission_contact_id_contact_id_fk" FOREIGN KEY ("contact_id") REFERENCES "ws"."contact"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ws"."lead_alert" ADD CONSTRAINT "lead_alert_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "core"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ws"."lead_alert" ADD CONSTRAINT "lead_alert_contact_id_contact_id_fk" FOREIGN KEY ("contact_id") REFERENCES "ws"."contact"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ws"."lead_check" ADD CONSTRAINT "lead_check_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "core"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ws"."lead_check" ADD CONSTRAINT "lead_check_mail_message_id_mail_message_id_fk" FOREIGN KEY ("mail_message_id") REFERENCES "ws"."mail_message"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ws"."lead_lesson" ADD CONSTRAINT "lead_lesson_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "core"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ws"."lead_lesson" ADD CONSTRAINT "lead_lesson_contact_id_contact_id_fk" FOREIGN KEY ("contact_id") REFERENCES "ws"."contact"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ws"."site_connection" ADD CONSTRAINT "site_connection_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "core"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "form_submission_once" ON "ws"."form_submission" USING btree ("workspace_id","door","entry_key");--> statement-breakpoint
CREATE INDEX "form_submission_by_contact" ON "ws"."form_submission" USING btree ("contact_id");--> statement-breakpoint
CREATE INDEX "form_submission_recent" ON "ws"."form_submission" USING btree ("workspace_id","received_at");--> statement-breakpoint
CREATE INDEX "lead_alert_waiting" ON "ws"."lead_alert" USING btree ("workspace_id","state");--> statement-breakpoint
CREATE INDEX "lead_alert_by_contact" ON "ws"."lead_alert" USING btree ("contact_id");--> statement-breakpoint
CREATE UNIQUE INDEX "lead_check_once" ON "ws"."lead_check" USING btree ("mail_message_id");--> statement-breakpoint
CREATE INDEX "lead_check_waiting" ON "ws"."lead_check" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "lead_lesson_once" ON "ws"."lead_lesson" USING btree ("workspace_id","address");--> statement-breakpoint
CREATE UNIQUE INDEX "site_connection_one" ON "ws"."site_connection" USING btree ("workspace_id");--> statement-breakpoint
-- Rule 1: every new customer table goes behind the wall in the same change that makes it.
SELECT core.put_behind_wall('ws.site_connection');
--> statement-breakpoint
SELECT core.put_behind_wall('ws.form_submission');
--> statement-breakpoint
SELECT core.put_behind_wall('ws.lead_alert');
--> statement-breakpoint
SELECT core.put_behind_wall('ws.lead_check');
--> statement-breakpoint
SELECT core.put_behind_wall('ws.lead_lesson');

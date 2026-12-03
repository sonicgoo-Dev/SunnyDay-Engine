CREATE TABLE "ws"."morning_sent" (
	"workspace_id" uuid NOT NULL,
	"day" text NOT NULL,
	"outcome" text DEFAULT 'sending' NOT NULL,
	"quiet" boolean DEFAULT false NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "morning_sent_workspace_id_day_pk" PRIMARY KEY("workspace_id","day")
);
--> statement-breakpoint
CREATE TABLE "ws"."note" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"text" text NOT NULL,
	"by_user_id" text,
	"about_contact_id" uuid,
	"state" text DEFAULT 'sorting' NOT NULL,
	"paused_why" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"filed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "ws"."note_fact" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"note_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"text" text NOT NULL,
	"contact_id" uuid,
	"person_name" text,
	"part" text NOT NULL,
	"value" text,
	"relation" text,
	"answer" text DEFAULT 'waiting' NOT NULL,
	"answered_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "ws"."today_done" (
	"workspace_id" uuid NOT NULL,
	"contact_id" uuid NOT NULL,
	"done_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "today_done_workspace_id_contact_id_pk" PRIMARY KEY("workspace_id","contact_id")
);
--> statement-breakpoint
ALTER TABLE "ws"."morning_sent" ADD CONSTRAINT "morning_sent_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "core"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ws"."note" ADD CONSTRAINT "note_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "core"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ws"."note" ADD CONSTRAINT "note_about_contact_id_contact_id_fk" FOREIGN KEY ("about_contact_id") REFERENCES "ws"."contact"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ws"."note_fact" ADD CONSTRAINT "note_fact_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "core"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ws"."note_fact" ADD CONSTRAINT "note_fact_note_id_note_id_fk" FOREIGN KEY ("note_id") REFERENCES "ws"."note"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ws"."note_fact" ADD CONSTRAINT "note_fact_contact_id_contact_id_fk" FOREIGN KEY ("contact_id") REFERENCES "ws"."contact"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ws"."today_done" ADD CONSTRAINT "today_done_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "core"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ws"."today_done" ADD CONSTRAINT "today_done_contact_id_contact_id_fk" FOREIGN KEY ("contact_id") REFERENCES "ws"."contact"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "note_by_state" ON "ws"."note" USING btree ("workspace_id","state","created_at");--> statement-breakpoint
CREATE INDEX "note_fact_by_note" ON "ws"."note_fact" USING btree ("note_id","position");--> statement-breakpoint
CREATE INDEX "note_fact_by_contact" ON "ws"."note_fact" USING btree ("contact_id");--> statement-breakpoint
SELECT core.put_behind_wall('ws.note');--> statement-breakpoint
SELECT core.put_behind_wall('ws.note_fact');--> statement-breakpoint
SELECT core.put_behind_wall('ws.today_done');--> statement-breakpoint
SELECT core.put_behind_wall('ws.morning_sent');

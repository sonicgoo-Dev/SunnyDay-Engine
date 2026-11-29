CREATE TABLE "ws"."guide_question" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"question" text NOT NULL,
	"screen" text NOT NULL,
	"reason" text NOT NULL,
	"said" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ws"."guide_question" ADD CONSTRAINT "guide_question_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "core"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "guide_question_when" ON "ws"."guide_question" USING btree ("workspace_id","created_at");--> statement-breakpoint
SELECT core.put_behind_wall('ws.guide_question');
ALTER TABLE "model_calls" ADD COLUMN "step_id" uuid;--> statement-breakpoint
ALTER TABLE "run_steps" ADD COLUMN "parent_id" uuid;--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "about" text;--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "fault" text;--> statement-breakpoint
CREATE INDEX "model_calls_run" ON "model_calls" USING btree ("run_id");
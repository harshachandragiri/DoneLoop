DROP INDEX "tests_one_open";--> statement-breakpoint
ALTER TABLE "model_calls" ADD COLUMN "name" text;--> statement-breakpoint
ALTER TABLE "model_calls" ADD COLUMN "prompt" text;--> statement-breakpoint
ALTER TABLE "model_calls" ADD COLUMN "input" text;--> statement-breakpoint
ALTER TABLE "model_calls" ADD COLUMN "output" text;--> statement-breakpoint
ALTER TABLE "tests" ADD COLUMN "recall" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "tests_one_open" ON "tests" USING btree ("goal_id","recall") WHERE status = 'open';
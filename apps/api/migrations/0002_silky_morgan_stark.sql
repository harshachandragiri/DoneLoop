ALTER TABLE "model_calls" ADD COLUMN "cost_inr" double precision DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE "model_calls" SET "cost_inr" = 1.18 * (CASE "capability" WHEN 'chat' THEN coalesce("input_tokens", 0) * 10 + coalesce("output_tokens", 0) * 25 WHEN 'embedding' THEN coalesce("input_tokens", 0) * 2 ELSE 0 END) / 1000000.0;

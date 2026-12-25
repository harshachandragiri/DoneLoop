ALTER TABLE "checks" ADD COLUMN "twist" jsonb;--> statement-breakpoint
ALTER TABLE "checks" ADD COLUMN "scene" jsonb;--> statement-breakpoint
ALTER TABLE "checks" ADD COLUMN "review_token" text;--> statement-breakpoint
ALTER TABLE "checks" ADD COLUMN "reviewer" jsonb;--> statement-breakpoint
ALTER TABLE "checks" ADD CONSTRAINT "checks_review_token_unique" UNIQUE("review_token");
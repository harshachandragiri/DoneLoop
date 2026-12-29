CREATE TABLE "ai_prices" (
	"id" integer PRIMARY KEY NOT NULL,
	"prices" jsonb NOT NULL,
	"limits" jsonb NOT NULL,
	"changed_by" text NOT NULL,
	"changed_at" timestamp with time zone NOT NULL
);

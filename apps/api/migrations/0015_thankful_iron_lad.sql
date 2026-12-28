ALTER TABLE "chat_messages" ADD COLUMN "files" jsonb;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "keep_until" timestamp with time zone;
ALTER TABLE "provision_jobs" ADD COLUMN "locked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "revocation_jobs" ADD COLUMN "locked_at" timestamp with time zone;
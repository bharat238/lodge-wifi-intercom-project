CREATE EXTENSION IF NOT EXISTS pgcrypto;--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS citext;--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS btree_gist;--> statement-breakpoint
CREATE TYPE "public"."audit_actor_type" AS ENUM('staff', 'guest', 'system');--> statement-breakpoint
CREATE TYPE "public"."booking_status" AS ENUM('scheduled', 'provisioning', 'active', 'revoking', 'closed', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."call_outcome" AS ENUM('answered', 'missed', 'declined', 'cancelled', 'busy', 'failed', 'ended_at_checkout');--> statement-breakpoint
CREATE TYPE "public"."call_state" AS ENUM('ringing', 'accepted', 'connected', 'ended');--> statement-breakpoint
CREATE TYPE "public"."callback_request_status" AS ENUM('open', 'done');--> statement-breakpoint
CREATE TYPE "public"."provision_job_status" AS ENUM('queued', 'running', 'done', 'failed_retrying');--> statement-breakpoint
CREATE TYPE "public"."request_status" AS ENUM('requested', 'confirmed', 'completed', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."request_type" AS ENUM('water_bottle', 'fresh_towels', 'room_cleaning', 'late_checkout');--> statement-breakpoint
CREATE TYPE "public"."revocation_job_status" AS ENUM('queued', 'running', 'verifying', 'done', 'failed_retrying');--> statement-breakpoint
CREATE TYPE "public"."staff_role" AS ENUM('receptionist', 'manager', 'admin');--> statement-breakpoint
CREATE TYPE "public"."whatsapp_mode" AS ENUM('link', 'cloud');--> statement-breakpoint
CREATE TYPE "public"."whatsapp_outbox_status" AS ENUM('prepared', 'sent_by_staff', 'queued', 'sent', 'delivered', 'failed');--> statement-breakpoint
CREATE TABLE "apk_releases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version_name" text NOT NULL,
	"version_code" integer NOT NULL,
	"file_path" text NOT NULL,
	"sha256" text NOT NULL,
	"size_bytes" bigint NOT NULL,
	"is_current" boolean DEFAULT false NOT NULL,
	"uploaded_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_type" "audit_actor_type" NOT NULL,
	"actor_id" uuid,
	"action" text NOT NULL,
	"entity_type" text,
	"entity_id" uuid,
	"ip" "inet",
	"detail" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bookings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"room_id" uuid NOT NULL,
	"guest_name" text NOT NULL,
	"guest_phone_e164" text NOT NULL,
	"check_in_at" timestamp with time zone NOT NULL,
	"check_out_at" timestamp with time zone NOT NULL,
	"stay_range" "tstzrange" GENERATED ALWAYS AS ( tstzrange(check_in_at, check_out_at)) STORED,
	"status" "booking_status" DEFAULT 'scheduled' NOT NULL,
	"device_limit" smallint DEFAULT 2 NOT NULL,
	"router_username" text NOT NULL,
	"wifi_token_enc" "bytea" NOT NULL,
	"wifi_token_key_id" smallint NOT NULL,
	"activation_code_hash" "bytea" NOT NULL,
	"activation_code_used_count" integer DEFAULT 0 NOT NULL,
	"activation_expires_at" timestamp with time zone NOT NULL,
	"guest_sessions_revoked_at" timestamp with time zone,
	"router_provisioned_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bookings_device_limit_check" CHECK ("bookings"."device_limit" between 1 and 5),
	CONSTRAINT "bookings_activation_code_used_count_check" CHECK ("bookings"."activation_code_used_count" >= 0),
	CONSTRAINT "bookings_checkout_after_checkin_check" CHECK ("bookings"."check_out_at" > "bookings"."check_in_at")
);
--> statement-breakpoint
CREATE TABLE "callback_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_id" uuid NOT NULL,
	"call_id" uuid,
	"status" "callback_request_status" DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"done_by" uuid
);
--> statement-breakpoint
CREATE TABLE "calls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_id" uuid NOT NULL,
	"room_id" uuid NOT NULL,
	"state" "call_state" DEFAULT 'ringing' NOT NULL,
	"outcome" "call_outcome",
	"accepted_by" uuid,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"answered_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"duration_seconds" integer,
	CONSTRAINT "calls_duration_seconds_check" CHECK ("calls"."duration_seconds" is null or "calls"."duration_seconds" >= 0)
);
--> statement-breakpoint
CREATE TABLE "guest_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_id" uuid NOT NULL,
	"room_id" uuid NOT NULL,
	"type" "request_type" NOT NULL,
	"note" text,
	"status" "request_status" DEFAULT 'requested' NOT NULL,
	"handled_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "guest_requests_note_length_check" CHECK ("guest_requests"."note" is null or length("guest_requests"."note") <= 200)
);
--> statement-breakpoint
CREATE TABLE "guest_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_id" uuid NOT NULL,
	"token_hash" "bytea" NOT NULL,
	"device_id_hash" "bytea" NOT NULL,
	"device_label" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "lodge_settings" (
	"id" smallint PRIMARY KEY NOT NULL,
	"lodge_name" text NOT NULL,
	"wifi_ssid" text NOT NULL,
	"hotspot_login_url" text,
	"default_checkout_time" time DEFAULT '11:00:00' NOT NULL,
	"breakfast_hours" text,
	"reception_hours" text,
	"help_text" text,
	"portal_base_url" text DEFAULT 'http://lodge.lan' NOT NULL,
	"api_base_url" text DEFAULT 'https://lodge.lan' NOT NULL,
	"device_limit_default" smallint DEFAULT 2 NOT NULL,
	"whatsapp_mode" "whatsapp_mode" DEFAULT 'link' NOT NULL,
	"timezone" text DEFAULT 'Asia/Kolkata' NOT NULL,
	CONSTRAINT "lodge_settings_singleton_check" CHECK ("lodge_settings"."id" = 1),
	CONSTRAINT "lodge_settings_device_limit_default_check" CHECK ("lodge_settings"."device_limit_default" between 1 and 5)
);
--> statement-breakpoint
CREATE TABLE "provision_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_id" uuid NOT NULL,
	"status" "provision_job_status" DEFAULT 'queued' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_error" text,
	CONSTRAINT "provision_jobs_attempts_check" CHECK ("provision_jobs"."attempts" >= 0)
);
--> statement-breakpoint
CREATE TABLE "revocation_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_id" uuid NOT NULL,
	"status" "revocation_job_status" DEFAULT 'queued' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"steps" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"done_at" timestamp with time zone,
	CONSTRAINT "revocation_jobs_attempts_check" CHECK ("revocation_jobs"."attempts" >= 0)
);
--> statement-breakpoint
CREATE TABLE "rooms" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"room_number" text NOT NULL,
	"floor" integer,
	"room_type" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "router_health" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"ok" boolean NOT NULL,
	"latency_ms" integer NOT NULL,
	"detail" text
);
--> statement-breakpoint
CREATE TABLE "router_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_id" uuid NOT NULL,
	"mac" "macaddr" NOT NULL,
	"ip" "inet" NOT NULL,
	"device_label" text,
	"first_seen_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL,
	"bytes_in" bigint DEFAULT 0 NOT NULL,
	"bytes_out" bigint DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settings_secrets_meta" (
	"key_id" smallint PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"retired_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "staff_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"staff_id" uuid NOT NULL,
	"token_hash" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL,
	"ip" "inet",
	"user_agent" text,
	"revoked_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "staff_users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"username" "citext" NOT NULL,
	"display_name" text NOT NULL,
	"role" "staff_role" NOT NULL,
	"password_hash" text NOT NULL,
	"totp_secret_enc" "bytea",
	"totp_enabled" boolean DEFAULT false NOT NULL,
	"recovery_code_hashes" text[] DEFAULT '{}'::text[] NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"failed_login_count" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone,
	"last_login_at" timestamp with time zone,
	"must_change_password" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_users_failed_login_count_check" CHECK ("staff_users"."failed_login_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "whatsapp_outbox" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_id" uuid NOT NULL,
	"to_phone_e164" text NOT NULL,
	"mode" "whatsapp_mode" NOT NULL,
	"body" text NOT NULL,
	"status" "whatsapp_outbox_status" DEFAULT 'prepared' NOT NULL,
	"provider_message_id" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	CONSTRAINT "whatsapp_outbox_attempts_check" CHECK ("whatsapp_outbox"."attempts" >= 0)
);
--> statement-breakpoint
ALTER TABLE "apk_releases" ADD CONSTRAINT "apk_releases_uploaded_by_staff_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."staff_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_created_by_staff_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."staff_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "callback_requests" ADD CONSTRAINT "callback_requests_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "callback_requests" ADD CONSTRAINT "callback_requests_call_id_calls_id_fk" FOREIGN KEY ("call_id") REFERENCES "public"."calls"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "callback_requests" ADD CONSTRAINT "callback_requests_done_by_staff_users_id_fk" FOREIGN KEY ("done_by") REFERENCES "public"."staff_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calls" ADD CONSTRAINT "calls_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calls" ADD CONSTRAINT "calls_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calls" ADD CONSTRAINT "calls_accepted_by_staff_users_id_fk" FOREIGN KEY ("accepted_by") REFERENCES "public"."staff_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guest_requests" ADD CONSTRAINT "guest_requests_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guest_requests" ADD CONSTRAINT "guest_requests_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guest_requests" ADD CONSTRAINT "guest_requests_handled_by_staff_users_id_fk" FOREIGN KEY ("handled_by") REFERENCES "public"."staff_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guest_sessions" ADD CONSTRAINT "guest_sessions_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provision_jobs" ADD CONSTRAINT "provision_jobs_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revocation_jobs" ADD CONSTRAINT "revocation_jobs_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "router_sessions" ADD CONSTRAINT "router_sessions_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_sessions" ADD CONSTRAINT "staff_sessions_staff_id_staff_users_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whatsapp_outbox" ADD CONSTRAINT "whatsapp_outbox_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "apk_releases_version_code_uidx" ON "apk_releases" USING btree ("version_code");--> statement-breakpoint
CREATE INDEX "audit_log_at_idx" ON "audit_log" USING btree ("at");--> statement-breakpoint
CREATE INDEX "audit_log_action_idx" ON "audit_log" USING btree ("action");--> statement-breakpoint
CREATE UNIQUE INDEX "bookings_router_username_uidx" ON "bookings" USING btree ("router_username") WHERE "bookings"."status" not in ('closed', 'cancelled');--> statement-breakpoint
CREATE UNIQUE INDEX "bookings_activation_code_hash_uidx" ON "bookings" USING btree ("activation_code_hash");--> statement-breakpoint
CREATE INDEX "bookings_status_check_in_idx" ON "bookings" USING btree ("status","check_in_at");--> statement-breakpoint
CREATE INDEX "bookings_status_check_out_idx" ON "bookings" USING btree ("status","check_out_at");--> statement-breakpoint
CREATE INDEX "bookings_router_username_idx" ON "bookings" USING btree ("router_username");--> statement-breakpoint
CREATE INDEX "callback_requests_status_created_at_idx" ON "callback_requests" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "calls_started_at_idx" ON "calls" USING btree ("started_at");--> statement-breakpoint
CREATE INDEX "calls_booking_id_idx" ON "calls" USING btree ("booking_id");--> statement-breakpoint
CREATE INDEX "guest_requests_status_created_at_idx" ON "guest_requests" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "guest_sessions_token_hash_uidx" ON "guest_sessions" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "guest_sessions_booking_id_idx" ON "guest_sessions" USING btree ("booking_id");--> statement-breakpoint
CREATE UNIQUE INDEX "provision_jobs_booking_id_uidx" ON "provision_jobs" USING btree ("booking_id");--> statement-breakpoint
CREATE INDEX "provision_jobs_status_next_attempt_idx" ON "provision_jobs" USING btree ("status","next_attempt_at");--> statement-breakpoint
CREATE UNIQUE INDEX "revocation_jobs_booking_id_uidx" ON "revocation_jobs" USING btree ("booking_id");--> statement-breakpoint
CREATE INDEX "revocation_jobs_status_next_attempt_idx" ON "revocation_jobs" USING btree ("status","next_attempt_at");--> statement-breakpoint
CREATE UNIQUE INDEX "rooms_room_number_uidx" ON "rooms" USING btree ("room_number");--> statement-breakpoint
CREATE INDEX "router_sessions_booking_id_idx" ON "router_sessions" USING btree ("booking_id");--> statement-breakpoint
CREATE INDEX "router_sessions_is_active_idx" ON "router_sessions" USING btree ("is_active");--> statement-breakpoint
CREATE UNIQUE INDEX "staff_sessions_token_hash_uidx" ON "staff_sessions" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "staff_sessions_staff_id_idx" ON "staff_sessions" USING btree ("staff_id");--> statement-breakpoint
CREATE UNIQUE INDEX "staff_users_username_uidx" ON "staff_users" USING btree ("username");--> statement-breakpoint
CREATE INDEX "whatsapp_outbox_status_created_at_idx" ON "whatsapp_outbox" USING btree ("status","created_at");--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_no_overlap" EXCLUDE USING gist ("room_id" WITH =, "stay_range" WITH &&) WHERE ("status" NOT IN ('cancelled', 'closed'));--> statement-breakpoint
CREATE OR REPLACE FUNCTION "audit_log_reject_mutation_fn"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is append-only' USING ERRCODE = '55000';
END;
$$;--> statement-breakpoint
CREATE TRIGGER "audit_log_reject_mutation" BEFORE UPDATE OR DELETE ON "audit_log" FOR EACH ROW EXECUTE FUNCTION "audit_log_reject_mutation_fn"();--> statement-breakpoint
CREATE TRIGGER "audit_log_reject_truncate" BEFORE TRUNCATE ON "audit_log" FOR EACH STATEMENT EXECUTE FUNCTION "audit_log_reject_mutation_fn"();--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lodgelink_app') THEN
    EXECUTE 'REVOKE UPDATE, DELETE, TRUNCATE ON TABLE audit_log FROM lodgelink_app';
  END IF;
END;
$$;
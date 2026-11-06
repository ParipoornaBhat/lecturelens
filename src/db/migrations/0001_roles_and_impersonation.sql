ALTER TABLE "roles" ALTER COLUMN "key" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "roles" ADD COLUMN "is_system" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "roles" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "impersonator_id" uuid;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_impersonator_id_users_id_fk" FOREIGN KEY ("impersonator_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
DROP TYPE "public"."role_key";--> statement-breakpoint
UPDATE "roles" SET "is_system" = true WHERE "key" IN ('admin', 'faculty', 'ta', 'student');--> statement-breakpoint
INSERT INTO "role_permissions" ("role_id", "permission") SELECT "id", 'users.impersonate' FROM "roles" WHERE "key" = 'admin' ON CONFLICT DO NOTHING;

CREATE INDEX "file_assets_inst_idx" ON "file_assets" USING btree ("institution_id");--> statement-breakpoint
CREATE INDEX "audio_chunks_status_idx" ON "lecture_audio_chunks" USING btree ("session_id","status");--> statement-breakpoint
CREATE INDEX "lectures_published_idx" ON "lecture_sessions" USING btree ("offering_id","sent_at") WHERE "lecture_sessions"."status" = 'published' and "lecture_sessions"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "timeline_session_type_idx" ON "lecture_timeline_events" USING btree ("session_id","type","at_ms");--> statement-breakpoint
CREATE INDEX "segments_fts_idx" ON "transcript_segments" USING gin (to_tsvector('simple', coalesce("corrected_text", "raw_text")));--> statement-breakpoint
CREATE INDEX "glossary_fts_idx" ON "glossary_terms" USING gin (to_tsvector('simple', "term" || ' ' || "definition"));--> statement-breakpoint
CREATE INDEX "access_links_student_idx" ON "lecture_access_links" USING btree ("student_id");--> statement-breakpoint
CREATE INDEX "lecture_views_student_idx" ON "lecture_views" USING btree ("student_id","created_at");--> statement-breakpoint
CREATE INDEX "note_sections_fts_idx" ON "note_sections" USING gin (to_tsvector('simple', "heading" || ' ' || "body_markdown"));--> statement-breakpoint
CREATE INDEX "quiz_sets_session_idx" ON "quiz_sets" USING btree ("session_id","status");--> statement-breakpoint
CREATE INDEX "student_questions_student_idx" ON "student_questions" USING btree ("student_id","created_at");--> statement-breakpoint
CREATE INDEX "email_messages_inst_idx" ON "email_messages" USING btree ("institution_id","created_at");--> statement-breakpoint
CREATE INDEX "notifications_unread_idx" ON "notifications" USING btree ("user_id") WHERE "notifications"."read_at" is null;--> statement-breakpoint
ALTER TABLE "lecture_audio_chunks" ADD CONSTRAINT "audio_chunks_range" CHECK ("lecture_audio_chunks"."end_ms" >= "lecture_audio_chunks"."start_ms");--> statement-breakpoint
ALTER TABLE "lecture_sessions" ADD CONSTRAINT "lectures_active_ms_nonneg" CHECK ("lecture_sessions"."active_ms" >= 0);--> statement-breakpoint
ALTER TABLE "transcript_segments" ADD CONSTRAINT "segments_range" CHECK ("transcript_segments"."end_ms" >= "transcript_segments"."start_ms");--> statement-breakpoint
ALTER TABLE "quiz_questions" ADD CONSTRAINT "quiz_questions_marks_nonneg" CHECK ("quiz_questions"."marks" >= 0 and "quiz_questions"."negative_marks" >= 0);--> statement-breakpoint
ALTER TABLE "quiz_sets" ADD CONSTRAINT "quiz_sets_attempts_positive" CHECK ("quiz_sets"."attempts_allowed" >= 1);
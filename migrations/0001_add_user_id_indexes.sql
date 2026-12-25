CREATE INDEX "puzzle_attempts_user_idx" ON "puzzle_attempts" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "saved_positions_user_idx" ON "saved_positions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "training_logs_user_idx" ON "training_logs" USING btree ("user_id");
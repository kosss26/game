ALTER TABLE progresses ADD COLUMN IF NOT EXISTS notify_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now();
CREATE INDEX IF NOT EXISTS idx_progresses_notify_attempt ON progresses(notify_attempt_at) WHERE completed=TRUE AND notified_at IS NULL;
CREATE OR REPLACE FUNCTION claim_chapter_notice(p_progress_id UUID)
RETURNS BOOLEAN AS $$
BEGIN
 UPDATE progresses SET notify_attempt_at=now()+interval '5 minutes'
 WHERE id=p_progress_id AND completed AND notified_at IS NULL AND notify_attempt_at<=now();
 RETURN FOUND;
END
$$ LANGUAGE plpgsql SET search_path=public;

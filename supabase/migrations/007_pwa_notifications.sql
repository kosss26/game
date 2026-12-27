CREATE TABLE IF NOT EXISTS push_subscriptions (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 endpoint TEXT NOT NULL UNIQUE,
 p256dh TEXT NOT NULL,
 auth TEXT NOT NULL,
 enabled BOOLEAN NOT NULL DEFAULT TRUE,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_push_user ON push_subscriptions(user_id,enabled);
CREATE OR REPLACE FUNCTION set_notification_pref(p_user_id UUID,p_key TEXT,p_value BOOLEAN,p_offset INT)
RETURNS BOOLEAN AS $$
BEGIN
 IF p_key NOT IN ('notifications_enabled','web_push_enabled','email_notifications_enabled') OR abs(p_offset)>840 THEN RETURN FALSE; END IF;
 UPDATE users SET meta=jsonb_set(jsonb_set(coalesce(meta,'{}'::jsonb),ARRAY[p_key],to_jsonb(p_value),true),'{notification_offset}',to_jsonb(p_offset),true) WHERE id=p_user_id AND NOT is_guest;
 IF NOT FOUND THEN RETURN FALSE; END IF;
 IF p_value THEN UPDATE progresses SET notify_attempt_at=now() WHERE user_id=p_user_id AND completed AND notified_at IS NULL; END IF;
 RETURN TRUE;
END
$$ LANGUAGE plpgsql SET search_path=public;

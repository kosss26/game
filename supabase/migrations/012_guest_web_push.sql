-- Guest Web Push uses the same server-issued session and explicit browser consent.
-- Guests never gain email/Telegram notification privileges.
CREATE OR REPLACE FUNCTION set_notification_pref(p_user_id UUID,p_key TEXT,p_value BOOLEAN,p_offset INT)
RETURNS BOOLEAN AS $$
BEGIN
 IF p_key IS NULL OR p_key NOT IN ('notifications_enabled','web_push_enabled','email_notifications_enabled') OR p_value IS NULL OR p_offset IS NULL OR p_offset NOT BETWEEN -840 AND 840 THEN RETURN FALSE; END IF;
 UPDATE users SET meta=jsonb_set(jsonb_set(coalesce(meta,'{}'::jsonb),ARRAY[p_key],to_jsonb(p_value),true),'{notification_offset}',to_jsonb(p_offset),true)
 WHERE id=p_user_id AND (NOT is_guest OR p_key='web_push_enabled');
 IF NOT FOUND THEN RETURN FALSE; END IF;
 IF p_value THEN UPDATE progresses SET notify_attempt_at=now() WHERE user_id=p_user_id AND completed AND notified_at IS NULL; END IF;
 RETURN TRUE;
END
$$ LANGUAGE plpgsql SET search_path=public;

-- Registration and consent change commit together. Limit recipients to the
-- sender's delivery limit. A different session may recover an existing browser
-- subscription only if it possesses both of the original subscription keys.
CREATE OR REPLACE FUNCTION register_web_push(p_user_id UUID,p_endpoint TEXT,p_p256dh TEXT,p_auth TEXT,p_offset INT)
RETURNS BOOLEAN AS $$
BEGIN
 IF p_endpoint IS NULL OR length(p_endpoint)>2048 OR p_p256dh IS NULL OR p_auth IS NULL
    OR p_p256dh !~ '^[A-Za-z0-9_-]{87}$' OR p_auth !~ '^[A-Za-z0-9_-]{22}$'
    OR p_offset IS NULL OR p_offset NOT BETWEEN -840 AND 840 THEN RETURN FALSE; END IF;
 PERFORM 1 FROM users WHERE id=p_user_id FOR UPDATE;
 IF NOT FOUND THEN RETURN FALSE; END IF;
 IF (SELECT count(*) FROM push_subscriptions WHERE user_id=p_user_id AND enabled)>=10
    AND NOT EXISTS(SELECT 1 FROM push_subscriptions WHERE user_id=p_user_id AND endpoint=p_endpoint AND enabled) THEN RETURN FALSE; END IF;
 INSERT INTO push_subscriptions(user_id,endpoint,p256dh,auth,enabled)
 VALUES(p_user_id,p_endpoint,p_p256dh,p_auth,true)
 ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id,p256dh=excluded.p256dh,auth=excluded.auth,enabled=true
 WHERE push_subscriptions.user_id=excluded.user_id OR (push_subscriptions.p256dh=excluded.p256dh AND push_subscriptions.auth=excluded.auth);
 IF NOT FOUND THEN RETURN FALSE; END IF;
 IF NOT set_notification_pref(p_user_id,'web_push_enabled',true,p_offset) THEN
    RAISE EXCEPTION 'Unable to save push preference';
 END IF;
 RETURN TRUE;
END
$$ LANGUAGE plpgsql SET search_path=public;

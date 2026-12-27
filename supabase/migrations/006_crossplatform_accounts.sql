-- Additive, replay-safe migration. Existing UUIDs and positive Telegram IDs stay unchanged.
ALTER TABLE users ALTER COLUMN telegram_id DROP NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_version INT NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS referral_code UUID NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX IF NOT EXISTS users_referral_code_key ON users(referral_code);

CREATE TABLE IF NOT EXISTS auth_identities (
  provider TEXT NOT NULL CHECK(provider IN ('email','telegram')),
  subject TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  verified_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(provider,subject),
  UNIQUE(user_id,provider)
);
ALTER TABLE auth_identities ENABLE ROW LEVEL SECURITY;
-- Canonical Telegram ID remains on users during transition for the existing bot.
INSERT INTO auth_identities(provider,subject,user_id)
 SELECT 'telegram',telegram_id::text,id FROM users WHERE telegram_id>0
 ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS email_codes (
  id UUID PRIMARY KEY,
  requester_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT now()+interval '10 minutes',
  attempts INT NOT NULL DEFAULT 0,
  used_at TIMESTAMPTZ
);
ALTER TABLE email_codes ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS email_codes_email_time ON email_codes(email,created_at);
CREATE INDEX IF NOT EXISTS email_codes_requester_time ON email_codes(requester_id,created_at);
CREATE TABLE IF NOT EXISTS merged_progress_archive (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 story_id UUID NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
 previous_run JSONB NOT NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE merged_progress_archive ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION reserve_email_code(p_id UUID,p_requester UUID,p_email TEXT,p_hash TEXT)
RETURNS BOOLEAN AS $$
BEGIN
 IF p_email<>lower(p_email) OR length(p_email)>254 OR length(p_hash)<>64 THEN RETURN FALSE; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('email:'||p_email));
 PERFORM pg_advisory_xact_lock(hashtext('requester:'||p_requester::text));
 IF EXISTS(SELECT 1 FROM email_codes WHERE (email=p_email OR requester_id=p_requester) AND created_at>now()-interval '60 seconds') THEN RETURN FALSE; END IF;
 IF (SELECT count(*) FROM email_codes WHERE email=p_email AND created_at>now()-interval '1 hour')>=5 OR
    (SELECT count(*) FROM email_codes WHERE requester_id=p_requester AND created_at>now()-interval '1 hour')>=5 THEN RETURN FALSE; END IF;
 DELETE FROM email_codes WHERE created_at<now()-interval '1 day';
 UPDATE email_codes SET used_at=now() WHERE requester_id=p_requester AND used_at IS NULL;
 INSERT INTO email_codes(id,requester_id,email,code_hash) VALUES(p_id,p_requester,p_email,p_hash);
 RETURN TRUE;
END
$$ LANGUAGE plpgsql SET search_path=public;

-- Called only after proof of the existing session and the emailed one-time code.
-- Merge coherent whole story runs, not inconsistent chapters from two routes.
CREATE OR REPLACE FUNCTION verify_email_code(p_id UUID,p_requester UUID,p_hash TEXT,p_merge BOOLEAN)
RETURNS JSONB AS $$
DECLARE
 c email_codes%ROWTYPE;
 source_user users%ROWTYPE;
 target_user users%ROWTYPE;
 target_id UUID;
 story UUID;
 source_score BIGINT;
 target_score BIGINT;
 merged_endings JSONB;
BEGIN
 SELECT * INTO c FROM email_codes WHERE id=p_id AND requester_id=p_requester FOR UPDATE;
 IF NOT FOUND OR c.used_at IS NOT NULL OR c.expires_at<=now() OR c.attempts>=5 THEN RETURN jsonb_build_object('status','invalid'); END IF;
 IF c.code_hash<>p_hash THEN
   UPDATE email_codes SET attempts=attempts+1 WHERE id=p_id;
   RETURN jsonb_build_object('status','invalid');
 END IF;
 PERFORM pg_advisory_xact_lock(hashtext('email:'||c.email));
 SELECT user_id INTO target_id FROM auth_identities WHERE provider='email' AND subject=c.email;
 PERFORM 1 FROM users WHERE id IN (p_requester,coalesce(target_id,p_requester)) ORDER BY id FOR UPDATE;
 SELECT * INTO source_user FROM users WHERE id=p_requester;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','invalid'); END IF;
 IF EXISTS(SELECT 1 FROM auth_identities WHERE user_id=p_requester AND provider='email' AND subject<>c.email) THEN
   RETURN jsonb_build_object('status','different_email');
 END IF;
 IF target_id IS NULL OR target_id=p_requester THEN
   INSERT INTO auth_identities(provider,subject,user_id) VALUES('email',c.email,p_requester) ON CONFLICT DO NOTHING;
   UPDATE users SET is_guest=FALSE,telegram_id=CASE WHEN telegram_id<0 THEN NULL ELSE telegram_id END,
      first_name=CASE WHEN is_guest THEN 'Читатель' ELSE first_name END WHERE id=p_requester;
   UPDATE email_codes SET used_at=now() WHERE id=p_id;
   RETURN jsonb_build_object('status','ok','userId',p_requester);
 END IF;
 SELECT * INTO target_user FROM users WHERE id=target_id;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','invalid'); END IF;
 IF EXISTS(SELECT 1 FROM admin_users WHERE user_id IN (p_requester,target_id)) OR
    (coalesce(source_user.telegram_id,0)>0 AND coalesce(target_user.telegram_id,0)>0) THEN
   RETURN jsonb_build_object('status','manual');
 END IF;
 IF NOT p_merge THEN RETURN jsonb_build_object('status','confirm_merge'); END IF;
 -- Prefer the most completed chapters, then the highest chapter, then the more complete history.
 FOR story IN SELECT DISTINCT story_id FROM progresses WHERE user_id=p_requester LOOP
   SELECT coalesce(sum(CASE WHEN p.completed THEN 1000000000 ELSE 0 END)+max(d.day_number)*1000000+sum(jsonb_array_length(p.history)),0)
     INTO source_score FROM progresses p JOIN days d ON d.id=p.day_id WHERE p.user_id=p_requester AND p.story_id=story;
   SELECT coalesce(sum(CASE WHEN p.completed THEN 1000000000 ELSE 0 END)+max(d.day_number)*1000000+sum(jsonb_array_length(p.history)),0)
     INTO target_score FROM progresses p JOIN days d ON d.id=p.day_id WHERE p.user_id=target_id AND p.story_id=story;
   IF source_score>target_score THEN
     INSERT INTO merged_progress_archive(user_id,story_id,previous_run)
      SELECT target_id,story,to_jsonb(p) FROM progresses p WHERE p.user_id=target_id AND p.story_id=story;
     DELETE FROM progresses WHERE user_id=target_id AND story_id=story;
     UPDATE progresses SET user_id=target_id WHERE user_id=p_requester AND story_id=story;
   ELSE
     INSERT INTO merged_progress_archive(user_id,story_id,previous_run)
       SELECT target_id,story,to_jsonb(p) FROM progresses p WHERE p.user_id=p_requester AND p.story_id=story;
   END IF;
 END LOOP;
 -- Preserve purchases, order receipts and event history, even when the other run won.
 UPDATE purchases SET user_id=target_id WHERE user_id=p_requester;
 UPDATE payment_orders SET user_id=target_id WHERE user_id=p_requester;
 IF to_regclass('public.web_payment_orders') IS NOT NULL THEN UPDATE web_payment_orders SET user_id=target_id WHERE user_id=p_requester; END IF;
 IF to_regclass('public.push_subscriptions') IS NOT NULL THEN UPDATE push_subscriptions SET user_id=target_id WHERE user_id=p_requester; END IF;
 IF to_regclass('public.web_support_requests') IS NOT NULL THEN UPDATE web_support_requests SET user_id=target_id WHERE user_id=p_requester; END IF;
 UPDATE product_events SET user_id=target_id WHERE user_id=p_requester;
 UPDATE ending_shares SET user_id=target_id WHERE user_id=p_requester;
 UPDATE merged_progress_archive SET user_id=target_id WHERE user_id=p_requester;
 DELETE FROM choice_events a WHERE a.user_id=p_requester AND EXISTS(SELECT 1 FROM choice_events b WHERE b.user_id=target_id AND b.scene_id=a.scene_id);
 UPDATE choice_events SET user_id=target_id WHERE user_id=p_requester;
 -- Merge collections per story, never replace one with another.
 SELECT coalesce(jsonb_object_agg(k,arr),'{}'::jsonb) INTO merged_endings FROM (
   SELECT k,jsonb_agg(DISTINCT value) arr FROM (
     SELECT key k,jsonb_array_elements(value) value FROM jsonb_each(coalesce(source_user.meta->'endings','{}'::jsonb))
     UNION ALL SELECT key k,jsonb_array_elements(value) value FROM jsonb_each(coalesce(target_user.meta->'endings','{}'::jsonb))
   ) v GROUP BY k
 ) e;
 IF coalesce(source_user.telegram_id,0)>0 THEN
   UPDATE users SET telegram_id=NULL WHERE id=p_requester;
   UPDATE users SET telegram_id=source_user.telegram_id,first_name=source_user.first_name,username=source_user.username,photo_url=source_user.photo_url,
       bot_blocked=source_user.bot_blocked WHERE id=target_id;
 END IF;
 -- A source without a positive Telegram ID has no identity except guest session.
 UPDATE auth_identities SET user_id=target_id WHERE user_id=p_requester AND provider='telegram';
 UPDATE users SET referred_by=target_id WHERE referred_by=p_requester AND id<>target_id;
 UPDATE users SET referred_by=NULL WHERE id=target_id AND referred_by=p_requester;
 UPDATE users SET is_guest=FALSE,
   skip_credits=skip_credits+source_user.skip_credits,
   meta=(source_user.meta||meta)||jsonb_build_object('endings',merged_endings)
   WHERE id=target_id;
 -- Old session tokens refer to the removed source UUID and cannot authenticate.
 DELETE FROM users WHERE id=p_requester;
 RETURN jsonb_build_object('status','ok','userId',target_id);
END
$$ LANGUAGE plpgsql SET search_path=public;

CREATE TABLE IF NOT EXISTS referral_rewards (
 referred_user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 referrer_id UUID REFERENCES users(id) ON DELETE SET NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE referral_rewards ENABLE ROW LEVEL SECURITY;
-- Historical Telegram referrals were awarded by the old signup path. Don't award twice.
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM app_settings WHERE key='crossplatform_referral_backfill_v1') THEN
  INSERT INTO referral_rewards(referred_user_id,referrer_id)
   SELECT id,referred_by FROM users WHERE telegram_id>0 AND NOT is_guest AND referred_by IS NOT NULL ON CONFLICT DO NOTHING;
  INSERT INTO app_settings(key,value) VALUES('crossplatform_referral_backfill_v1','true'::jsonb) ON CONFLICT DO NOTHING;
 END IF;
END $$;
CREATE OR REPLACE FUNCTION grant_verified_referral(p_user_id UUID,p_amount INT)
RETURNS BOOLEAN AS $$
DECLARE ref UUID;
BEGIN
 SELECT referred_by INTO ref FROM users WHERE id=p_user_id AND NOT is_guest FOR UPDATE;
 IF ref IS NULL OR ref=p_user_id OR p_amount<=0 OR NOT EXISTS(SELECT 1 FROM users WHERE id=ref AND NOT is_guest) THEN RETURN FALSE; END IF;
 INSERT INTO referral_rewards(referred_user_id,referrer_id) VALUES(p_user_id,ref) ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN RETURN FALSE; END IF;
 UPDATE users SET skip_credits=skip_credits+p_amount WHERE id=ref;
 RETURN TRUE;
END
$$ LANGUAGE plpgsql SET search_path=public;

CREATE TABLE IF NOT EXISTS web_support_requests(
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id UUID REFERENCES users(id) ON DELETE SET NULL,
 kind TEXT NOT NULL CHECK(kind IN ('support','payment','privacy')),
 message TEXT NOT NULL CHECK(length(message) BETWEEN 5 AND 2000),
 status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','resolved')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE web_support_requests ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_web_support_user_time ON web_support_requests(user_id,created_at);
CREATE OR REPLACE FUNCTION reserve_support_request(p_user_id UUID,p_kind TEXT,p_message TEXT)
RETURNS UUID AS $$
DECLARE result UUID;
BEGIN
 PERFORM 1 FROM users WHERE id=p_user_id FOR UPDATE;
 IF NOT FOUND OR length(p_message)<5 OR length(p_message)>2000 OR p_kind NOT IN ('support','payment','privacy') THEN RETURN NULL;END IF;
 IF (SELECT count(*) FROM web_support_requests WHERE user_id=p_user_id AND created_at>now()-interval '1 hour')>=3 THEN RETURN NULL;END IF;
 INSERT INTO web_support_requests(user_id,kind,message) VALUES(p_user_id,p_kind,p_message) RETURNING id INTO result;
 RETURN result;
END
$$ LANGUAGE plpgsql SET search_path=public;
ALTER TABLE web_support_requests ADD COLUMN IF NOT EXISTS reply TEXT;

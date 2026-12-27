-- =====================================================================
-- «Полночь» — интерактивные чат-истории для Telegram
-- Полная схема БД (для нового проекта Supabase).
-- Для уже существующей базы v0.1 используйте supabase/migrations/002_release_v1.sql
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ---------------------------------------------------------------------
-- Пользователи (синхронизируются из Telegram; гости — отрицательный telegram_id)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  telegram_id BIGINT UNIQUE NOT NULL,
  first_name TEXT NOT NULL,
  last_name TEXT,
  username TEXT,
  photo_url TEXT,
  language_code TEXT,
  is_guest BOOLEAN NOT NULL DEFAULT FALSE,
  referred_by UUID REFERENCES users(id) ON DELETE SET NULL,
  skip_credits INT NOT NULL DEFAULT 0 CHECK (skip_credits >= 0),
  bot_blocked BOOLEAN NOT NULL DEFAULT FALSE,
  -- endings: { [story_id]: string[] } — коллекция открытых концовок
  meta JSONB NOT NULL DEFAULT '{}',
  last_seen_at TIMESTAMPTZ DEFAULT NOW(),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS admin_users (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('viewer', 'editor', 'admin')),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ---------------------------------------------------------------------
-- Контент
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS stories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE,
  title TEXT NOT NULL,
  description TEXT,
  cover_style TEXT DEFAULT 'noir',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  sort_order INT NOT NULL DEFAULT 0,
  -- characters, endings, tagline, genre, age_rating, accent
  meta JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS days (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  story_id UUID NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  day_number INT NOT NULL CHECK (day_number > 0),
  title TEXT NOT NULL,
  unlock_at TIMESTAMPTZ,
  estimated_minutes INT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  -- background_style, recap_text, wait_hours, script, teaser
  meta JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(story_id, day_number)
);

CREATE TABLE IF NOT EXISTS scenes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  day_id UUID NOT NULL REFERENCES days(id) ON DELETE CASCADE,
  sort_index INT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('message', 'typing', 'pause', 'choice', 'input', 'system', 'jump', 'set', 'end')),
  speaker TEXT CHECK (speaker IN ('npc', 'me', 'system') OR speaker IS NULL),
  text TEXT,
  meta JSONB DEFAULT '{}',
  next_scene_id UUID REFERENCES scenes(id) ON DELETE SET NULL,
  tag TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_scenes_tag ON scenes(day_id, tag) WHERE tag IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_scenes_day_sort ON scenes(day_id, sort_index);

CREATE TABLE IF NOT EXISTS choices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scene_id UUID NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  goto_tag TEXT,
  goto_scene_id UUID REFERENCES scenes(id) ON DELETE SET NULL,
  set_flags JSONB DEFAULT '{}',
  condition TEXT,
  sort_index INT NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_choices_scene ON choices(scene_id);

CREATE TABLE IF NOT EXISTS snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  day_id UUID NOT NULL REFERENCES days(id) ON DELETE CASCADE,
  version INT NOT NULL,
  snapshot_json JSONB NOT NULL,
  published_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(day_id, version)
);

CREATE INDEX IF NOT EXISTS idx_snapshots_day ON snapshots(day_id, version DESC);

-- ---------------------------------------------------------------------
-- Прогресс игроков
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS progresses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  story_id UUID NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  day_id UUID NOT NULL REFERENCES days(id) ON DELETE CASCADE,
  -- scene_id хранится как текст из снапшота (без FK: снапшоты неизменяемы,
  -- а черновые сцены могут быть удалены при повторном импорте)
  scene_id TEXT,
  flags JSONB DEFAULT '{}',
  history JSONB NOT NULL DEFAULT '[]',
  state JSONB NOT NULL DEFAULT '{}',
  snapshot_version INT,
  completed BOOLEAN DEFAULT FALSE,
  completed_at TIMESTAMPTZ,
  notified_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, story_id, day_id)
);

CREATE INDEX IF NOT EXISTS idx_progresses_user ON progresses(user_id);
CREATE INDEX IF NOT EXISTS idx_progresses_story ON progresses(story_id);
CREATE INDEX IF NOT EXISTS idx_progresses_notify ON progresses(completed, notified_at) WHERE completed = TRUE;

CREATE TABLE IF NOT EXISTS choice_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  story_id UUID NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  day_id UUID NOT NULL REFERENCES days(id) ON DELETE CASCADE,
  scene_id TEXT NOT NULL,
  choice_id TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_choice_events_scene ON choice_events(scene_id);
CREATE INDEX IF NOT EXISTS idx_choice_events_day ON choice_events(day_id);
-- Один голос на игрока на сцену выбора: статистика «как выбрали другие» честная
CREATE UNIQUE INDEX IF NOT EXISTS uq_choice_events_user_scene ON choice_events(user_id, scene_id);

-- ---------------------------------------------------------------------
-- Покупки (Telegram Stars)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS purchases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  story_id UUID REFERENCES stories(id) ON DELETE CASCADE,
  product TEXT NOT NULL CHECK (product IN ('skip_day', 'season_pass')),
  day_number INT,
  stars INT NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'stars' CHECK (source IN ('stars', 'credit', 'gift')),
  telegram_charge_id TEXT UNIQUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_purchases_user_story ON purchases(user_id, story_id);

-- ---------------------------------------------------------------------
-- updated_at
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS update_users_updated_at ON users;
CREATE TRIGGER update_users_updated_at BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
DROP TRIGGER IF EXISTS update_stories_updated_at ON stories;
CREATE TRIGGER update_stories_updated_at BEFORE UPDATE ON stories
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
DROP TRIGGER IF EXISTS update_days_updated_at ON days;
CREATE TRIGGER update_days_updated_at BEFORE UPDATE ON days
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
DROP TRIGGER IF EXISTS update_progresses_updated_at ON progresses;
CREATE TRIGGER update_progresses_updated_at BEFORE UPDATE ON progresses
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ---------------------------------------------------------------------
-- Row Level Security
-- Приложение работает с БД только с сервера через service role key.
-- Публичный anon key может читать лишь опубликованный каталог.
-- ---------------------------------------------------------------------
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE stories ENABLE ROW LEVEL SECURITY;
ALTER TABLE days ENABLE ROW LEVEL SECURITY;
ALTER TABLE scenes ENABLE ROW LEVEL SECURITY;
ALTER TABLE choices ENABLE ROW LEVEL SECURITY;
ALTER TABLE progresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE choice_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchases ENABLE ROW LEVEL SECURITY;

-- Настройки приложения, которые меняются из студии (например, бесплатный режим)
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE app_settings ENABLE ROW LEVEL SECURITY;

-- Журнал ошибок приложения (клиент и сервер). Одинаковые склеиваются по отпечатку.
CREATE TABLE IF NOT EXISTS error_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source TEXT NOT NULL,
  fingerprint TEXT NOT NULL UNIQUE,
  message TEXT NOT NULL,
  detail JSONB NOT NULL DEFAULT '{}',
  count INTEGER NOT NULL DEFAULT 1,
  first_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS error_events_last_at ON error_events (last_at DESC);
ALTER TABLE error_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone can read published stories" ON stories;
CREATE POLICY "Anyone can read published stories" ON stories
  FOR SELECT USING (status = 'published');

DROP POLICY IF EXISTS "Anyone can read published days" ON days;
CREATE POLICY "Anyone can read published days" ON days
  FOR SELECT USING (status = 'published');

-- Сцены, выборы и снапшоты — без публичного доступа:
-- контент дня отдаётся только сервером после проверки доступа (платные пропуски).

-- ---------------------------------------------------------------------
-- Функции
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION is_admin(user_uuid UUID)
RETURNS BOOLEAN AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM admin_users
    WHERE user_id = user_uuid AND role IN ('editor', 'admin')
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Статистика выборов по сцене снапшота
CREATE OR REPLACE FUNCTION get_choice_stats(p_scene_id TEXT)
RETURNS TABLE (choice_id TEXT, count BIGINT) AS $$
  SELECT ce.choice_id, COUNT(*)::BIGINT
  FROM choice_events ce
  WHERE ce.scene_id = p_scene_id
  GROUP BY ce.choice_id;
$$ LANGUAGE sql STABLE SET search_path = public;

-- Атомарное списание бесплатного пропуска
CREATE OR REPLACE FUNCTION consume_skip_credit(p_user_id UUID)
RETURNS BOOLEAN AS $$
DECLARE
  updated INT;
BEGIN
  UPDATE users SET skip_credits = skip_credits - 1
  WHERE id = p_user_id AND skip_credits > 0;
  GET DIAGNOSTICS updated = ROW_COUNT;
  RETURN updated > 0;
END;
$$ LANGUAGE plpgsql SET search_path = public;

-- Начисление бонуса за приглашённого друга
CREATE OR REPLACE FUNCTION grant_skip_credit(p_user_id UUID, p_amount INT)
RETURNS VOID AS $$
  UPDATE users SET skip_credits = skip_credits + p_amount WHERE id = p_user_id;
$$ LANGUAGE sql SET search_path = public;
-- Durable invoice quote and receipts. Apply before serving the new code.
CREATE TABLE IF NOT EXISTS payment_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  story_id UUID NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  product TEXT NOT NULL CHECK (product IN ('skip_day','season_pass')),
  day_number INT,
  stars INT NOT NULL CHECK (stars > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  approved_at TIMESTAMPTZ,
  CHECK ((product='skip_day' AND day_number > 1) OR (product='season_pass' AND day_number IS NULL))
);
CREATE TABLE IF NOT EXISTS payment_receipts (
  charge_id TEXT PRIMARY KEY,
  invoice_payload TEXT NOT NULL,
  telegram_id BIGINT NOT NULL,
  currency TEXT NOT NULL,
  stars INT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','granted','review')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE payment_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_receipts ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_payment_receipts_status ON payment_receipts(status,created_at);

CREATE OR REPLACE FUNCTION redeem_credit_atomic(p_user_id UUID, p_story_id UUID, p_day_number INT, p_wait_hours DOUBLE PRECISION)
RETURNS BOOLEAN AS $$
BEGIN
  -- Same player is serialized even if two devices submit simultaneously.
  PERFORM 1 FROM users WHERE id=p_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN FALSE; END IF;
  IF NOT EXISTS (SELECT 1 FROM days d JOIN stories s ON s.id=d.story_id
      WHERE d.story_id=p_story_id AND d.day_number=p_day_number AND d.status='published'
        AND s.status='published' AND p_day_number>1 AND (d.unlock_at IS NULL OR d.unlock_at<=now())) THEN RETURN FALSE; END IF;
  IF p_wait_hours<=0 OR NOT EXISTS (
    SELECT 1 FROM progresses p JOIN days d ON d.id=p.day_id
    WHERE p.user_id=p_user_id AND d.story_id=p_story_id AND d.day_number=p_day_number-1 AND p.completed
      AND p.completed_at IS NOT NULL AND p.completed_at+make_interval(secs=>p_wait_hours*3600)>now()
  ) THEN RETURN FALSE; END IF;
  IF EXISTS (SELECT 1 FROM purchases WHERE user_id=p_user_id AND story_id=p_story_id
    AND (product='season_pass' OR (product='skip_day' AND day_number=p_day_number))) THEN RETURN FALSE; END IF;
  IF EXISTS (SELECT 1 FROM progresses p JOIN days d ON d.id=p.day_id
    WHERE p.user_id=p_user_id AND d.story_id=p_story_id AND d.day_number=p_day_number) THEN RETURN FALSE; END IF;
  UPDATE users SET skip_credits=skip_credits-1 WHERE id=p_user_id AND skip_credits>0;
  IF NOT FOUND THEN RETURN FALSE; END IF;
  INSERT INTO purchases(user_id,story_id,product,day_number,stars,source)
    VALUES(p_user_id,p_story_id,'skip_day',p_day_number,0,'credit');
  RETURN TRUE;
END
$$ LANGUAGE plpgsql SET search_path=public;

-- A successful-payment update is either granted exactly once or durably flagged for review.
-- A database failure rolls back the transaction and the webhook returns 503 for retry.
CREATE OR REPLACE FUNCTION accept_stars_payment(p_charge_id TEXT, p_payload TEXT, p_telegram_id BIGINT, p_currency TEXT, p_stars INT)
RETURNS TEXT AS $$
DECLARE
  receipt payment_receipts%ROWTYPE;
  ord payment_orders%ROWTYPE;
BEGIN
  INSERT INTO payment_receipts(charge_id,invoice_payload,telegram_id,currency,stars)
    VALUES(p_charge_id,p_payload,p_telegram_id,p_currency,p_stars) ON CONFLICT DO NOTHING;
  SELECT * INTO receipt FROM payment_receipts WHERE charge_id=p_charge_id FOR UPDATE;
  IF receipt.invoice_payload<>p_payload OR receipt.telegram_id<>p_telegram_id OR receipt.currency<>p_currency OR receipt.stars<>p_stars THEN
    RETURN 'review';
  END IF;
  IF receipt.status='granted' THEN RETURN 'duplicate'; END IF;
  IF p_payload !~ '^order:[0-9a-fA-F-]{36}$' OR p_currency<>'XTR' OR p_stars<=0 THEN
    UPDATE payment_receipts SET status='review' WHERE charge_id=p_charge_id;
    RETURN 'review';
  END IF;
  SELECT o.* INTO ord FROM payment_orders o JOIN users u ON u.id=o.user_id
    WHERE o.id::text=substring(p_payload from 7) AND u.telegram_id=p_telegram_id AND o.approved_at IS NOT NULL AND o.stars=p_stars;
  IF NOT FOUND THEN
    UPDATE payment_receipts SET status='review' WHERE charge_id=p_charge_id;
    RETURN 'review';
  END IF;
  PERFORM 1 FROM users WHERE id=ord.user_id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM purchases WHERE user_id=ord.user_id AND story_id=ord.story_id AND (product='season_pass' OR (ord.product='skip_day' AND product='skip_day' AND day_number=ord.day_number)) AND telegram_charge_id IS DISTINCT FROM p_charge_id) THEN
    UPDATE payment_receipts SET status='review' WHERE charge_id=p_charge_id;
    RETURN 'review';
  END IF;
  IF EXISTS (SELECT 1 FROM payment_receipts WHERE invoice_payload=p_payload AND status='granted' AND charge_id<>p_charge_id) THEN
    UPDATE payment_receipts SET status='review' WHERE charge_id=p_charge_id;
    RETURN 'review';
  END IF;
  INSERT INTO purchases(user_id,story_id,product,day_number,stars,source,telegram_charge_id)
    VALUES(ord.user_id,ord.story_id,ord.product,ord.day_number,p_stars,'stars',p_charge_id)
    ON CONFLICT (telegram_charge_id) DO NOTHING;
  -- Do not acknowledge conflicting historical charge identifiers.
  IF NOT EXISTS(SELECT 1 FROM purchases WHERE telegram_charge_id=p_charge_id AND user_id=ord.user_id
    AND story_id=ord.story_id AND product=ord.product AND day_number IS NOT DISTINCT FROM ord.day_number AND stars=p_stars) THEN
    UPDATE payment_receipts SET status='review' WHERE charge_id=p_charge_id;
    RETURN 'review';
  END IF;
  UPDATE payment_receipts SET status='granted' WHERE charge_id=p_charge_id;
  RETURN 'granted';
END
$$ LANGUAGE plpgsql SET search_path=public;
CREATE TABLE IF NOT EXISTS product_events (
 event_key TEXT PRIMARY KEY,
 user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 story_id UUID REFERENCES stories(id) ON DELETE SET NULL,
 day_id UUID REFERENCES days(id) ON DELETE SET NULL,
 kind TEXT NOT NULL CHECK(kind IN ('open','story_view','chapter_start','first_choice','chapter_finish','story_finish','waiting','invoice','share')),
 source TEXT NOT NULL DEFAULT 'unknown',
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE product_events ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_product_events_kind_time ON product_events(kind,created_at);
CREATE INDEX IF NOT EXISTS idx_product_events_user_time ON product_events(user_id,created_at);
-- Lifetime immutable counts + 30-day matured UTC-day retention cohorts.
CREATE OR REPLACE FUNCTION get_product_analytics()
RETURNS JSONB AS $$
WITH opens AS (
 SELECT user_id, (created_at AT TIME ZONE 'UTC')::date AS d, source FROM product_events WHERE kind='open'
), first_open AS (
 SELECT DISTINCT ON(user_id) user_id,d,source FROM opens ORDER BY user_id,d
), cohort AS (
 SELECT f.user_id,f.d, f.source,
 EXISTS (SELECT 1 FROM opens o WHERE o.user_id=f.user_id AND o.d=f.d+1) AS r1,
 EXISTS (SELECT 1 FROM opens o WHERE o.user_id=f.user_id AND o.d=f.d+3) AS r3,
 EXISTS (SELECT 1 FROM opens o WHERE o.user_id=f.user_id AND o.d=f.d+7) AS r7
 FROM first_open f WHERE f.d >= (now() AT TIME ZONE 'UTC')::date-30
), stages AS (
 SELECT kind, count(DISTINCT user_id)::int AS readers, count(*)::int AS events FROM product_events GROUP BY kind
), sources AS (
 SELECT f.source, count(*)::int AS readers,
 count(*) FILTER(WHERE EXISTS(SELECT 1 FROM purchases p WHERE p.user_id=f.user_id AND p.source='stars'))::int AS buyers
 FROM first_open f GROUP BY f.source
), story_revenue AS (
 SELECT s.title,count(p.id)::int AS purchases,coalesce(sum(p.stars),0)::int AS stars
 FROM stories s LEFT JOIN purchases p ON p.story_id=s.id AND p.source='stars' GROUP BY s.id,s.title
)
SELECT jsonb_build_object(
 'stages',coalesce((SELECT jsonb_agg(stages) FROM stages),'[]'::jsonb),
 'sources',coalesce((SELECT jsonb_agg(sources) FROM sources),'[]'::jsonb),
 'storyRevenue',coalesce((SELECT jsonb_agg(story_revenue) FROM story_revenue),'[]'::jsonb),
 'retention', (SELECT jsonb_build_object(
 'd1',count(*) FILTER(WHERE r1 AND d<(now() AT TIME ZONE 'UTC')::date-1), 'n1',count(*) FILTER(WHERE d<(now() AT TIME ZONE 'UTC')::date-1),
 'd3',count(*) FILTER(WHERE r3 AND d<(now() AT TIME ZONE 'UTC')::date-3), 'n3',count(*) FILTER(WHERE d<(now() AT TIME ZONE 'UTC')::date-3),
 'd7',count(*) FILTER(WHERE r7 AND d<(now() AT TIME ZONE 'UTC')::date-7), 'n7',count(*) FILTER(WHERE d<(now() AT TIME ZONE 'UTC')::date-7)) FROM cohort),
 'paymentReview',(SELECT count(*) FROM payment_receipts WHERE status='review')
);
$$ LANGUAGE sql STABLE SET search_path=public;

CREATE OR REPLACE FUNCTION approve_stars_order(p_id UUID,p_telegram_id BIGINT,p_stars INT)
RETURNS BOOLEAN AS $$
DECLARE ord payment_orders%ROWTYPE;
BEGIN
  SELECT o.* INTO ord FROM payment_orders o JOIN users u ON u.id=o.user_id
   WHERE o.id=p_id AND u.telegram_id=p_telegram_id AND o.stars=p_stars
   AND o.created_at>now()-interval '24 hours';
  IF NOT FOUND THEN RETURN FALSE; END IF;
  PERFORM 1 FROM users WHERE id=ord.user_id FOR UPDATE;
  IF EXISTS(SELECT 1 FROM payment_receipts WHERE invoice_payload='order:'||p_id::text AND status='granted') THEN RETURN FALSE; END IF;
  IF EXISTS(SELECT 1 FROM payment_orders other WHERE other.user_id=ord.user_id AND other.story_id=ord.story_id
    AND other.id<>p_id AND other.approved_at>now()-interval '10 minutes'
    AND NOT EXISTS(SELECT 1 FROM payment_receipts r WHERE r.invoice_payload='order:'||other.id::text AND r.status='granted')) THEN RETURN FALSE; END IF;
  UPDATE payment_orders SET approved_at=now() WHERE id=p_id;
  RETURN TRUE;
END
$$ LANGUAGE plpgsql SET search_path=public;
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
CREATE OR REPLACE FUNCTION get_day_funnels()
RETURNS JSONB AS $$
 SELECT COALESCE(jsonb_agg(q ORDER BY q.sort_order,q.title),'[]'::jsonb)
 FROM (
 SELECT s.id AS "storyId", s.title, s.sort_order,
 COALESCE((SELECT jsonb_agg(jsonb_build_object('dayNumber',d.day_number,'title',d.title,
 'started',(SELECT count(*) FROM progresses p WHERE p.day_id=d.id),
 'completed',(SELECT count(*) FROM progresses p WHERE p.day_id=d.id AND p.completed)) ORDER BY d.day_number)
 FROM days d WHERE d.story_id=s.id),'[]'::jsonb) AS days
 FROM stories s
 ) q;
$$ LANGUAGE sql STABLE SET search_path=public;
-- Explicitly shared, spoiler-free comparisons. Only aggregate agreement is returned.
CREATE TABLE IF NOT EXISTS ending_shares (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 story_id UUID NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
 choices JSONB NOT NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE ending_shares ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_ending_shares_created ON ending_shares(created_at);
-- Chapter start/finish events are committed with progress itself (not a second network request).
CREATE OR REPLACE FUNCTION append_progress_events()
RETURNS TRIGGER AS $$
BEGIN
 IF TG_OP='INSERT' THEN
   INSERT INTO product_events(event_key,user_id,story_id,day_id,kind)
    VALUES(NEW.user_id::text||':chapter_start:'||NEW.id::text,NEW.user_id,NEW.story_id,NEW.day_id,'chapter_start')
    ON CONFLICT DO NOTHING;
 END IF;
 IF NEW.completed AND (TG_OP='INSERT' OR NOT OLD.completed) THEN
   INSERT INTO product_events(event_key,user_id,story_id,day_id,kind)
    VALUES(NEW.user_id::text||':chapter_finish:'||NEW.id::text,NEW.user_id,NEW.story_id,NEW.day_id,'chapter_finish')
    ON CONFLICT DO NOTHING;
   IF NEW.flags ? '__ending' THEN
     INSERT INTO product_events(event_key,user_id,story_id,day_id,kind)
       VALUES(NEW.user_id::text||':story_finish:'||NEW.id::text,NEW.user_id,NEW.story_id,NEW.day_id,'story_finish')
       ON CONFLICT DO NOTHING;
   END IF;
 END IF;
 RETURN NEW;
END
$$ LANGUAGE plpgsql SET search_path=public;
DROP TRIGGER IF EXISTS append_progress_events_trigger ON progresses;
CREATE TRIGGER append_progress_events_trigger AFTER INSERT OR UPDATE OF completed ON progresses FOR EACH ROW EXECUTE FUNCTION append_progress_events();
CREATE INDEX IF NOT EXISTS idx_progresses_day_completed ON progresses(day_id,completed);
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
-- Separate, immutable RUB order ledger. Existing Stars records are unchanged.
CREATE TABLE IF NOT EXISTS web_payment_orders (
 id INT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
 user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 story_id UUID NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
 product TEXT NOT NULL CHECK(product IN ('skip_day','season_pass')),
 day_number INT,
 amount_kopecks INT NOT NULL CHECK(amount_kopecks>0),
 mode TEXT NOT NULL CHECK(mode IN ('test','live')),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','granted','review')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 paid_at TIMESTAMPTZ,
 CHECK((product='skip_day' AND day_number>1) OR (product='season_pass' AND day_number IS NULL))
);
ALTER TABLE web_payment_orders ENABLE ROW LEVEL SECURITY;
CREATE TABLE IF NOT EXISTS web_payment_receipts (
 order_id INT NOT NULL,
 mode TEXT NOT NULL CHECK(mode IN ('test','live')),
 amount_kopecks INT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('granted','review')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 PRIMARY KEY(order_id,mode)
);
ALTER TABLE web_payment_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchases ADD COLUMN IF NOT EXISTS rubles_kopecks INT NOT NULL DEFAULT 0;
ALTER TABLE purchases ADD COLUMN IF NOT EXISTS web_order_id INT UNIQUE REFERENCES web_payment_orders(id) ON DELETE SET NULL;
ALTER TABLE purchases DROP CONSTRAINT IF EXISTS purchases_source_check;
ALTER TABLE purchases ADD CONSTRAINT purchases_source_check CHECK(source IN ('stars','credit','gift','robokassa','robokassa_test'));
CREATE INDEX IF NOT EXISTS idx_web_order_user ON web_payment_orders(user_id,created_at);
CREATE OR REPLACE FUNCTION accept_web_payment(p_order_id INT,p_mode TEXT,p_amount INT,p_allow_test BOOLEAN)
RETURNS TEXT AS $$
DECLARE ord web_payment_orders%ROWTYPE; receipt web_payment_receipts%ROWTYPE;
BEGIN
 PERFORM pg_advisory_xact_lock(p_order_id);
 SELECT * INTO receipt FROM web_payment_receipts WHERE order_id=p_order_id AND mode=p_mode;
 IF FOUND THEN
   IF receipt.amount_kopecks<>p_amount THEN RETURN 'review'; END IF;
   RETURN CASE WHEN receipt.status='granted' THEN 'duplicate' ELSE 'review' END;
 END IF;
 SELECT * INTO ord FROM web_payment_orders WHERE id=p_order_id;
 IF NOT FOUND OR ord.mode<>p_mode OR ord.amount_kopecks<>p_amount OR (p_mode='test' AND NOT p_allow_test) THEN
   INSERT INTO web_payment_receipts(order_id,mode,amount_kopecks,status) VALUES(p_order_id,p_mode,p_amount,'review');
   IF FOUND AND ord.id IS NOT NULL AND ord.mode=p_mode THEN UPDATE web_payment_orders SET status='review' WHERE id=p_order_id; END IF;
   RETURN 'review';
 END IF;
 PERFORM 1 FROM users WHERE id=ord.user_id FOR UPDATE;
 -- Same lock as Stars/bonus grant. Concurrent purchases across payment rails cannot double-grant.
 IF EXISTS(SELECT 1 FROM purchases p WHERE p.user_id=ord.user_id AND p.story_id=ord.story_id
     AND (p.source<>'robokassa_test' OR p_mode='test')
     AND (p.product='season_pass' OR (ord.product='skip_day' AND p.product='skip_day' AND p.day_number=ord.day_number))) THEN
   INSERT INTO web_payment_receipts(order_id,mode,amount_kopecks,status) VALUES(p_order_id,p_mode,p_amount,'review');
   UPDATE web_payment_orders SET status='review',paid_at=now() WHERE id=p_order_id;
   RETURN 'review';
 END IF;
 INSERT INTO purchases(user_id,story_id,product,day_number,stars,source,rubles_kopecks,web_order_id)
  VALUES(ord.user_id,ord.story_id,ord.product,ord.day_number,0,CASE WHEN p_mode='test' THEN 'robokassa_test' ELSE 'robokassa' END,p_amount,p_order_id);
 INSERT INTO web_payment_receipts(order_id,mode,amount_kopecks,status) VALUES(p_order_id,p_mode,p_amount,'granted');
 UPDATE web_payment_orders SET status='granted',paid_at=now() WHERE id=p_order_id;
 RETURN 'granted';
END
$$ LANGUAGE plpgsql SET search_path=public;
CREATE OR REPLACE FUNCTION reserve_web_payment(p_user_id UUID,p_story_id UUID,p_product TEXT,p_day_number INT,p_amount INT,p_mode TEXT)
RETURNS INT AS $$
DECLARE result INT;
BEGIN
 PERFORM 1 FROM users WHERE id=p_user_id AND NOT is_guest FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM auth_identities WHERE user_id=p_user_id AND provider='email') THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM purchases p WHERE p.user_id=p_user_id AND p.story_id=p_story_id AND (p.source<>'robokassa_test' OR p_mode='test') AND
  (p.product='season_pass' OR (p_product='skip_day' AND p.product='skip_day' AND p.day_number=p_day_number))) THEN RETURN NULL; END IF;
 SELECT id INTO result FROM web_payment_orders WHERE user_id=p_user_id AND story_id=p_story_id AND product=p_product
   AND day_number IS NOT DISTINCT FROM p_day_number AND mode=p_mode AND amount_kopecks=p_amount AND status='pending' AND created_at>now()-interval '15 minutes' ORDER BY id DESC LIMIT 1;
 IF FOUND THEN RETURN result; END IF;
 INSERT INTO web_payment_orders(user_id,story_id,product,day_number,amount_kopecks,mode) VALUES(p_user_id,p_story_id,p_product,p_day_number,p_amount,p_mode) RETURNING id INTO result;
 RETURN result;
END
$$ LANGUAGE plpgsql SET search_path=public;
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

CREATE OR REPLACE FUNCTION get_product_analytics()
RETURNS JSONB AS $$
WITH opens AS (
 SELECT user_id, (created_at AT TIME ZONE 'UTC')::date AS d, source FROM product_events WHERE kind='open'
), first_open AS (
 SELECT DISTINCT ON(user_id) user_id,d,source FROM opens ORDER BY user_id,d
), cohort AS (
 SELECT f.user_id,f.d, f.source,
 EXISTS (SELECT 1 FROM opens o WHERE o.user_id=f.user_id AND o.d=f.d+1) AS r1,
 EXISTS (SELECT 1 FROM opens o WHERE o.user_id=f.user_id AND o.d=f.d+3) AS r3,
 EXISTS (SELECT 1 FROM opens o WHERE o.user_id=f.user_id AND o.d=f.d+7) AS r7
 FROM first_open f WHERE f.d >= (now() AT TIME ZONE 'UTC')::date-30
), stages AS (
 SELECT kind, count(DISTINCT user_id)::int AS readers, count(*)::int AS events FROM product_events GROUP BY kind
), sources AS (
 SELECT f.source, count(*)::int AS readers,
 count(*) FILTER(WHERE EXISTS(SELECT 1 FROM purchases p WHERE p.user_id=f.user_id AND p.source IN ('stars','robokassa')))::int AS buyers
 FROM first_open f GROUP BY f.source
), story_revenue AS (
 SELECT s.title,count(p.id)::int AS purchases,coalesce(sum(p.stars),0)::int AS stars,coalesce(sum(p.rubles_kopecks),0)::bigint AS rubles_kopecks
 FROM stories s LEFT JOIN purchases p ON p.story_id=s.id AND p.source IN ('stars','robokassa') GROUP BY s.id,s.title
)
SELECT jsonb_build_object(
 'stages',coalesce((SELECT jsonb_agg(stages) FROM stages),'[]'::jsonb),
 'sources',coalesce((SELECT jsonb_agg(sources) FROM sources),'[]'::jsonb),
 'storyRevenue',coalesce((SELECT jsonb_agg(story_revenue) FROM story_revenue),'[]'::jsonb),
 'retention', (SELECT jsonb_build_object(
 'd1',count(*) FILTER(WHERE r1 AND d<(now() AT TIME ZONE 'UTC')::date-1), 'n1',count(*) FILTER(WHERE d<(now() AT TIME ZONE 'UTC')::date-1),
 'd3',count(*) FILTER(WHERE r3 AND d<(now() AT TIME ZONE 'UTC')::date-3), 'n3',count(*) FILTER(WHERE d<(now() AT TIME ZONE 'UTC')::date-3),
 'd7',count(*) FILTER(WHERE r7 AND d<(now() AT TIME ZONE 'UTC')::date-7), 'n7',count(*) FILTER(WHERE d<(now() AT TIME ZONE 'UTC')::date-7)) FROM cohort),
 'paymentReview',(SELECT count(*) FROM payment_receipts WHERE status='review')
);
$$ LANGUAGE sql STABLE SET search_path=public;
ALTER TABLE progresses ADD COLUMN IF NOT EXISTS checkpoint_revision INT NOT NULL DEFAULT 0;
CREATE OR REPLACE FUNCTION record_story_ending(p_user UUID,p_story UUID,p_ending TEXT)
RETURNS BOOLEAN AS $$
DECLARE current_meta JSONB; collection JSONB; endings JSONB;
BEGIN
 SELECT meta INTO current_meta FROM users WHERE id=p_user FOR UPDATE;
 IF NOT FOUND OR length(p_ending)=0 OR length(p_ending)>64 THEN RETURN FALSE;END IF;
 collection=coalesce(current_meta->'endings','{}'::jsonb);
 endings=coalesce(collection->p_story::text,'[]'::jsonb);
 IF NOT endings ? p_ending THEN endings=endings||jsonb_build_array(p_ending);END IF;
 UPDATE users SET meta=jsonb_set(coalesce(current_meta,'{}'::jsonb),'{endings}',jsonb_set(collection,ARRAY[p_story::text],endings,true),true) WHERE id=p_user;
 RETURN TRUE;
END
$$ LANGUAGE plpgsql SET search_path=public;
-- Completion and its ending collection are committed together.
CREATE OR REPLACE FUNCTION store_completed_ending()
RETURNS TRIGGER AS $$
BEGIN
 IF NEW.completed AND NOT OLD.completed AND NEW.flags ? '__ending' THEN
  PERFORM record_story_ending(NEW.user_id,NEW.story_id,NEW.flags->>'__ending');
 END IF;
 RETURN NEW;
END
$$ LANGUAGE plpgsql SET search_path=public;
DROP TRIGGER IF EXISTS store_completed_ending_trigger ON progresses;
CREATE TRIGGER store_completed_ending_trigger AFTER UPDATE OF completed ON progresses FOR EACH ROW EXECUTE FUNCTION store_completed_ending();

-- 013: immutable launch archive order; one receipt, multiple ordinary season entitlements.
ALTER TABLE payment_orders ADD COLUMN IF NOT EXISTS archive_story_ids UUID[];
ALTER TABLE web_payment_orders ADD COLUMN IF NOT EXISTS archive_story_ids UUID[];
ALTER TABLE payment_orders DROP CONSTRAINT IF EXISTS payment_orders_archive_shape;
ALTER TABLE payment_orders ADD CONSTRAINT payment_orders_archive_shape CHECK(archive_story_ids IS NULL OR (product='season_pass' AND story_id=archive_story_ids[1] AND cardinality(archive_story_ids) BETWEEN 2 AND 5));
ALTER TABLE web_payment_orders DROP CONSTRAINT IF EXISTS web_payment_orders_archive_shape;
ALTER TABLE web_payment_orders ADD CONSTRAINT web_payment_orders_archive_shape CHECK(archive_story_ids IS NULL OR (product='season_pass' AND story_id=archive_story_ids[1] AND cardinality(archive_story_ids) BETWEEN 2 AND 5));

ALTER TABLE purchases ADD COLUMN IF NOT EXISTS archive_order_ref TEXT;
CREATE INDEX IF NOT EXISTS idx_purchases_archive_ref ON purchases(archive_order_ref) WHERE archive_order_ref IS NOT NULL;
CREATE OR REPLACE FUNCTION valid_archive_stories(p_ids UUID[]) RETURNS BOOLEAN AS $$
 SELECT coalesce(cardinality(p_ids) BETWEEN 2 AND 5 AND cardinality(p_ids)=(SELECT count(DISTINCT id) FROM unnest(p_ids) id)
 AND cardinality(p_ids)=(SELECT count(*) FROM stories WHERE id=ANY(p_ids) AND status='published'
 AND slug IN ('beliy-shum','ne-spitsya','otlozhennye','petlya','severnoe-siyanie') AND coalesce(meta->>'free','false')<>'true'),false);
$$ LANGUAGE sql STABLE SET search_path=public;
CREATE OR REPLACE FUNCTION grant_archive_entitlements(p_user UUID,p_ids UUID[],p_source TEXT,p_amount INT,p_ref TEXT,p_charge TEXT,p_web_id INT) RETURNS BOOLEAN AS $$
DECLARE n INT; sid UUID;
BEGIN
 IF p_amount<=0 OR NOT valid_archive_stories(p_ids) OR p_source NOT IN ('stars','robokassa','robokassa_test') THEN RETURN FALSE; END IF;
 PERFORM 1 FROM users WHERE id=p_user FOR UPDATE; IF NOT FOUND THEN RETURN FALSE; END IF;
 IF EXISTS(SELECT 1 FROM purchases WHERE user_id=p_user AND story_id=ANY(p_ids) AND product='season_pass' AND (source<>'robokassa_test' OR p_source='robokassa_test')) THEN RETURN FALSE; END IF;
 n:=cardinality(p_ids);
 FOREACH sid IN ARRAY p_ids LOOP
   INSERT INTO purchases(user_id,story_id,product,day_number,stars,source,rubles_kopecks,telegram_charge_id,web_order_id,archive_order_ref)
   VALUES(p_user,sid,'season_pass',NULL,
     CASE WHEN p_source='stars' THEN p_amount/n+CASE WHEN sid=p_ids[1] THEN p_amount%n ELSE 0 END ELSE 0 END,p_source,
     CASE WHEN p_source<>'stars' THEN p_amount/n+CASE WHEN sid=p_ids[1] THEN p_amount%n ELSE 0 END ELSE 0 END,
     CASE WHEN sid=p_ids[1] THEN p_charge ELSE NULL END,CASE WHEN sid=p_ids[1] THEN p_web_id ELSE NULL END,p_ref);
 END LOOP;
 RETURN TRUE;
END $$ LANGUAGE plpgsql SET search_path=public;
CREATE OR REPLACE FUNCTION reserve_web_archive(p_user_id UUID,p_story_ids UUID[],p_amount INT,p_mode TEXT) RETURNS INT AS $$
DECLARE result INT;
BEGIN
 PERFORM 1 FROM users WHERE id=p_user_id AND NOT is_guest FOR UPDATE; IF NOT FOUND THEN RETURN NULL; END IF;
 IF p_amount<=0 OR p_mode NOT IN ('test','live') OR NOT valid_archive_stories(p_story_ids) THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM auth_identities WHERE user_id=p_user_id AND provider='email') THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM purchases WHERE user_id=p_user_id AND story_id=ANY(p_story_ids) AND product='season_pass' AND (source<>'robokassa_test' OR p_mode='test')) THEN RETURN NULL; END IF;
 SELECT id INTO result FROM web_payment_orders WHERE user_id=p_user_id AND archive_story_ids=p_story_ids AND mode=p_mode AND amount_kopecks=p_amount AND status='pending' AND created_at>now()-interval '15 minutes' ORDER BY id DESC LIMIT 1;
 IF FOUND THEN RETURN result; END IF;
 INSERT INTO web_payment_orders(user_id,story_id,product,day_number,amount_kopecks,mode,archive_story_ids) VALUES(p_user_id,p_story_ids[1],'season_pass',NULL,p_amount,p_mode,p_story_ids) RETURNING id INTO result;
 RETURN result;
END $$ LANGUAGE plpgsql SET search_path=public;

CREATE OR REPLACE FUNCTION accept_stars_payment(p_charge_id TEXT, p_payload TEXT, p_telegram_id BIGINT, p_currency TEXT, p_stars INT)
RETURNS TEXT AS $$
DECLARE
  receipt payment_receipts%ROWTYPE;
  ord payment_orders%ROWTYPE;
BEGIN
  INSERT INTO payment_receipts(charge_id,invoice_payload,telegram_id,currency,stars)
    VALUES(p_charge_id,p_payload,p_telegram_id,p_currency,p_stars) ON CONFLICT DO NOTHING;
  SELECT * INTO receipt FROM payment_receipts WHERE charge_id=p_charge_id FOR UPDATE;
  IF receipt.invoice_payload<>p_payload OR receipt.telegram_id<>p_telegram_id OR receipt.currency<>p_currency OR receipt.stars<>p_stars THEN
    RETURN 'review';
  END IF;
  IF receipt.status='granted' THEN RETURN 'duplicate'; END IF;
  IF p_payload !~ '^order:[0-9a-fA-F-]{36}$' OR p_currency<>'XTR' OR p_stars<=0 THEN
    UPDATE payment_receipts SET status='review' WHERE charge_id=p_charge_id;
    RETURN 'review';
  END IF;
  SELECT o.* INTO ord FROM payment_orders o JOIN users u ON u.id=o.user_id
    WHERE o.id::text=substring(p_payload from 7) AND u.telegram_id=p_telegram_id AND o.approved_at IS NOT NULL AND o.stars=p_stars;
  IF NOT FOUND THEN
    UPDATE payment_receipts SET status='review' WHERE charge_id=p_charge_id;
    RETURN 'review';
  END IF;
  PERFORM 1 FROM users WHERE id=ord.user_id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM purchases WHERE user_id=ord.user_id AND story_id=ord.story_id AND (product='season_pass' OR (ord.product='skip_day' AND product='skip_day' AND day_number=ord.day_number)) AND (source<>'robokassa_test') AND telegram_charge_id IS DISTINCT FROM p_charge_id) THEN
    UPDATE payment_receipts SET status='review' WHERE charge_id=p_charge_id;
    RETURN 'review';
  END IF;
  IF EXISTS (SELECT 1 FROM payment_receipts WHERE invoice_payload=p_payload AND status='granted' AND charge_id<>p_charge_id) THEN
    UPDATE payment_receipts SET status='review' WHERE charge_id=p_charge_id;
    RETURN 'review';
  END IF;
  IF ord.archive_story_ids IS NOT NULL THEN
    IF NOT grant_archive_entitlements(ord.user_id,ord.archive_story_ids,'stars',p_stars,'stars:'||ord.id::text,p_charge_id,NULL) THEN
      UPDATE payment_receipts SET status='review' WHERE charge_id=p_charge_id; RETURN 'review';
    END IF;
    UPDATE payment_receipts SET status='granted' WHERE charge_id=p_charge_id; RETURN 'granted';
  END IF;
  INSERT INTO purchases(user_id,story_id,product,day_number,stars,source,telegram_charge_id)
    VALUES(ord.user_id,ord.story_id,ord.product,ord.day_number,p_stars,'stars',p_charge_id)
    ON CONFLICT (telegram_charge_id) DO NOTHING;
  -- Do not acknowledge conflicting historical charge identifiers.
  IF NOT EXISTS(SELECT 1 FROM purchases WHERE telegram_charge_id=p_charge_id AND user_id=ord.user_id
    AND story_id=ord.story_id AND product=ord.product AND day_number IS NOT DISTINCT FROM ord.day_number AND stars=p_stars) THEN
    UPDATE payment_receipts SET status='review' WHERE charge_id=p_charge_id;
    RETURN 'review';
  END IF;
  UPDATE payment_receipts SET status='granted' WHERE charge_id=p_charge_id;
  RETURN 'granted';
END
$$ LANGUAGE plpgsql SET search_path=public;
CREATE OR REPLACE FUNCTION approve_stars_order(p_id UUID,p_telegram_id BIGINT,p_stars INT)
RETURNS BOOLEAN AS $$
DECLARE ord payment_orders%ROWTYPE;
BEGIN
  SELECT o.* INTO ord FROM payment_orders o JOIN users u ON u.id=o.user_id
   WHERE o.id=p_id AND u.telegram_id=p_telegram_id AND o.stars=p_stars
   AND o.created_at>now()-interval '24 hours';
  IF NOT FOUND THEN RETURN FALSE; END IF;
  PERFORM 1 FROM users WHERE id=ord.user_id FOR UPDATE;
  IF EXISTS(SELECT 1 FROM payment_receipts WHERE invoice_payload='order:'||p_id::text AND status='granted') THEN RETURN FALSE; END IF;
  IF ord.archive_story_ids IS NOT NULL AND (NOT valid_archive_stories(ord.archive_story_ids) OR EXISTS(SELECT 1 FROM purchases WHERE user_id=ord.user_id AND story_id=ANY(ord.archive_story_ids) AND product='season_pass' AND source<>'robokassa_test')) THEN RETURN FALSE; END IF;
  IF EXISTS(SELECT 1 FROM payment_orders other WHERE other.user_id=ord.user_id AND coalesce(other.archive_story_ids,ARRAY[other.story_id]) && coalesce(ord.archive_story_ids,ARRAY[ord.story_id])
    AND other.id<>p_id AND other.approved_at>now()-interval '10 minutes'
    AND NOT EXISTS(SELECT 1 FROM payment_receipts r WHERE r.invoice_payload='order:'||other.id::text AND r.status='granted')) THEN RETURN FALSE; END IF;
  UPDATE payment_orders SET approved_at=now() WHERE id=p_id;
  RETURN TRUE;
END
$$ LANGUAGE plpgsql SET search_path=public;
CREATE OR REPLACE FUNCTION accept_web_payment(p_order_id INT,p_mode TEXT,p_amount INT,p_allow_test BOOLEAN)
RETURNS TEXT AS $$
DECLARE ord web_payment_orders%ROWTYPE; receipt web_payment_receipts%ROWTYPE;
BEGIN
 PERFORM pg_advisory_xact_lock(p_order_id);
 SELECT * INTO receipt FROM web_payment_receipts WHERE order_id=p_order_id AND mode=p_mode;
 IF FOUND THEN
   IF receipt.amount_kopecks<>p_amount THEN RETURN 'review'; END IF;
   RETURN CASE WHEN receipt.status='granted' THEN 'duplicate' ELSE 'review' END;
 END IF;
 SELECT * INTO ord FROM web_payment_orders WHERE id=p_order_id;
 IF NOT FOUND OR ord.mode<>p_mode OR ord.amount_kopecks<>p_amount OR (p_mode='test' AND NOT p_allow_test) THEN
   INSERT INTO web_payment_receipts(order_id,mode,amount_kopecks,status) VALUES(p_order_id,p_mode,p_amount,'review');
   IF FOUND AND ord.id IS NOT NULL AND ord.mode=p_mode THEN UPDATE web_payment_orders SET status='review' WHERE id=p_order_id; END IF;
   RETURN 'review';
 END IF;
 PERFORM 1 FROM users WHERE id=ord.user_id FOR UPDATE;
 IF ord.archive_story_ids IS NOT NULL THEN
   IF grant_archive_entitlements(ord.user_id,ord.archive_story_ids,CASE WHEN p_mode='test' THEN 'robokassa_test' ELSE 'robokassa' END,p_amount,'web:'||ord.id::text,NULL,p_order_id) THEN
     INSERT INTO web_payment_receipts(order_id,mode,amount_kopecks,status) VALUES(p_order_id,p_mode,p_amount,'granted');
     UPDATE web_payment_orders SET status='granted',paid_at=now() WHERE id=p_order_id; RETURN 'granted';
   END IF;
   INSERT INTO web_payment_receipts(order_id,mode,amount_kopecks,status) VALUES(p_order_id,p_mode,p_amount,'review');
   UPDATE web_payment_orders SET status='review',paid_at=now() WHERE id=p_order_id; RETURN 'review';
 END IF;
 -- Same lock as Stars/bonus grant. Concurrent purchases across payment rails cannot double-grant.
 IF EXISTS(SELECT 1 FROM purchases p WHERE p.user_id=ord.user_id AND p.story_id=ord.story_id
     AND (p.source<>'robokassa_test' OR p_mode='test')
     AND (p.product='season_pass' OR (ord.product='skip_day' AND p.product='skip_day' AND p.day_number=ord.day_number))) THEN
   INSERT INTO web_payment_receipts(order_id,mode,amount_kopecks,status) VALUES(p_order_id,p_mode,p_amount,'review');
   UPDATE web_payment_orders SET status='review',paid_at=now() WHERE id=p_order_id;
   RETURN 'review';
 END IF;
 INSERT INTO purchases(user_id,story_id,product,day_number,stars,source,rubles_kopecks,web_order_id)
  VALUES(ord.user_id,ord.story_id,ord.product,ord.day_number,0,CASE WHEN p_mode='test' THEN 'robokassa_test' ELSE 'robokassa' END,p_amount,p_order_id);
 INSERT INTO web_payment_receipts(order_id,mode,amount_kopecks,status) VALUES(p_order_id,p_mode,p_amount,'granted');
 UPDATE web_payment_orders SET status='granted',paid_at=now() WHERE id=p_order_id;
 RETURN 'granted';
END
$$ LANGUAGE plpgsql SET search_path=public;
CREATE OR REPLACE FUNCTION reserve_web_payment(p_user_id UUID,p_story_id UUID,p_product TEXT,p_day_number INT,p_amount INT,p_mode TEXT)
RETURNS INT AS $$
DECLARE result INT;
BEGIN
 PERFORM 1 FROM users WHERE id=p_user_id AND NOT is_guest FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM auth_identities WHERE user_id=p_user_id AND provider='email') THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM purchases p WHERE p.user_id=p_user_id AND p.story_id=p_story_id AND (p.source<>'robokassa_test' OR p_mode='test') AND
  (p.product='season_pass' OR (p_product='skip_day' AND p.product='skip_day' AND p.day_number=p_day_number))) THEN RETURN NULL; END IF;
 SELECT id INTO result FROM web_payment_orders WHERE user_id=p_user_id AND story_id=p_story_id AND product=p_product
   AND archive_story_ids IS NULL AND day_number IS NOT DISTINCT FROM p_day_number AND mode=p_mode AND amount_kopecks=p_amount AND status='pending' AND created_at>now()-interval '15 minutes' ORDER BY id DESC LIMIT 1;
 IF FOUND THEN RETURN result; END IF;
 INSERT INTO web_payment_orders(user_id,story_id,product,day_number,amount_kopecks,mode) VALUES(p_user_id,p_story_id,p_product,p_day_number,p_amount,p_mode) RETURNING id INTO result;
 RETURN result;
END
$$ LANGUAGE plpgsql SET search_path=public;

CREATE OR REPLACE FUNCTION reset_reader_progress(p_user_id UUID,p_story_id UUID,p_day_id UUID,p_wait_hours DOUBLE PRECISION) RETURNS BOOLEAN AS $$
DECLARE d RECORD; latest INT;
BEGIN
 PERFORM 1 FROM users WHERE id=p_user_id FOR UPDATE; IF NOT FOUND THEN RETURN FALSE; END IF;
 IF p_day_id IS NOT NULL THEN
   SELECT max(days.day_number) INTO latest FROM progresses JOIN days ON days.id=progresses.day_id WHERE progresses.user_id=p_user_id AND progresses.story_id=p_story_id;
   IF NOT EXISTS(SELECT 1 FROM days WHERE id=p_day_id AND story_id=p_story_id AND day_number=latest) THEN RETURN FALSE; END IF;
 END IF;
 FOR d IN SELECT x.day_number FROM days x WHERE x.story_id=p_story_id AND x.status='published' AND x.day_number>1 AND
  (EXISTS(SELECT 1 FROM progresses p WHERE p.user_id=p_user_id AND p.story_id=p_story_id AND p.day_id=x.id)
    OR EXISTS(SELECT 1 FROM progresses p JOIN days prev ON prev.id=p.day_id WHERE p.user_id=p_user_id AND p.story_id=p_story_id AND prev.day_number=x.day_number-1 AND p.completed AND p.completed_at+make_interval(secs=>coalesce((x.meta->>'wait_hours')::double precision,p_wait_hours)*3600)<=now() AND (x.unlock_at IS NULL OR x.unlock_at<=now())))
 LOOP
   IF NOT EXISTS(SELECT 1 FROM purchases WHERE user_id=p_user_id AND story_id=p_story_id AND (product='season_pass' OR (product='skip_day' AND day_number=d.day_number))) THEN
    INSERT INTO purchases(user_id,story_id,product,day_number,source,stars) VALUES(p_user_id,p_story_id,'skip_day',d.day_number,'gift',0);
   END IF;
 END LOOP;
 DELETE FROM progresses WHERE user_id=p_user_id AND story_id=p_story_id AND (p_day_id IS NULL OR day_id=p_day_id);
 RETURN TRUE;
END $$ LANGUAGE plpgsql SET search_path=public;

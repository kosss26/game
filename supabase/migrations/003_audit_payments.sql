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

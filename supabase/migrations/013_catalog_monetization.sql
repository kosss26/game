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

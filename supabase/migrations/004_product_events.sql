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
 'd1',count(*) FILTER(WHERE r1 AND d<=(now() AT TIME ZONE 'UTC')::date-1), 'n1',count(*) FILTER(WHERE d<=(now() AT TIME ZONE 'UTC')::date-1),
 'd3',count(*) FILTER(WHERE r3 AND d<=(now() AT TIME ZONE 'UTC')::date-3), 'n3',count(*) FILTER(WHERE d<=(now() AT TIME ZONE 'UTC')::date-3),
 'd7',count(*) FILTER(WHERE r7 AND d<=(now() AT TIME ZONE 'UTC')::date-7), 'n7',count(*) FILTER(WHERE d<=(now() AT TIME ZONE 'UTC')::date-7)) FROM cohort),
 'paymentReview',(SELECT count(*) FROM payment_receipts WHERE status='review')
);
$$ LANGUAGE sql STABLE SET search_path=public;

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

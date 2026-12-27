-- The Nth UTC day must have entirely elapsed before its cohort is mature.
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

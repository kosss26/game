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

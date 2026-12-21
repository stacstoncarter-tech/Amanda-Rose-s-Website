-- Pure comparison helper; legacy quality output without a binding is insufficient.
CREATE FUNCTION public.rose_exec_review_matches(p_binding jsonb,p_review jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
SELECT coalesce(jsonb_typeof(p_binding)='object' AND p_binding <> '{}'::jsonb
 AND p_review->>'decision'='approved'
 AND p_review->'binding'=p_binding
 AND length(trim(p_review->>'evidence'))>=20,false)
$$;
REVOKE ALL ON FUNCTION public.rose_exec_review_matches(jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.rose_exec_publication_ready(p_campaign uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path TO '' AS $$
SELECT coalesce((SELECT public.rose_exec_review_matches(public.rose_exec_publication_binding(p_campaign),t.output)
FROM public.rose_exec_tasks t WHERE t.campaign_id=p_campaign AND t.kind='quality' AND t.status='done'),false)
$$;
REVOKE ALL ON FUNCTION public.rose_exec_publication_ready(uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Rollback test assertions (run separately after candidate installation):
-- DO $$ DECLARE b jsonb := '{"revision":"synthetic","artwork_version":"1"}'; r jsonb; BEGIN
-- r:=jsonb_build_object('decision','approved','binding',b,'evidence','Synthetic combined review evidence');
-- IF NOT public.rose_exec_review_matches(b,r) THEN RAISE EXCEPTION 'matching review rejected'; END IF;
-- IF public.rose_exec_review_matches(b,jsonb_build_object('evidence','Legacy generic verification')) OR public.rose_exec_review_matches(NULL,r) OR public.rose_exec_review_matches(b||'{"artwork_version":"2"}'::jsonb,r) OR public.rose_exec_review_matches(b,r||'{"decision":"rejected"}'::jsonb) THEN RAISE EXCEPTION 'fail closed regression'; END IF;
-- IF public.rose_exec_publication_ready('00000000-0000-0000-0000-000000000000') THEN RAISE EXCEPTION 'unknown campaign accepted'; END IF;
-- END $$;
